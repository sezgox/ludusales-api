import { describe, expect, it } from 'vitest';
import { calculatePublication, type Member, type Publication } from '../src/challenge-calculation';
import { parseChallengeSettings } from '../src/challenge-settings';

const bounds={start:'2026-12-01',end:'2026-12-31',today:'2026-12-14',precision:0};
const members:Member[]=[{id:1,code:'z',fullName:'Ana',zone:'Norte',teamId:'north',teamColor:'#123456',active:true},{id:2,code:'a',fullName:'Bea',zone:'Sur',teamId:'south',teamColor:'#654321',active:true}];
const settings=parseChallengeSettings({metrics:[{key:'ventas',label:'Ventas',kind:'sum',integer:true},{key:'calidad',label:'Calidad',kind:'latest',integer:false}],rules:[{metric:'ventas',label:'Ventas',rate:10}],tieBreakers:['calidad'],
  missions:[{id:'m',title:'Vende',description:'Una venta',kind:'all',metric:'ventas',threshold:1,start:'2026-12-01',end:'2026-12-10',reward:30,featured:true}],
  badges:[{id:'b',title:'Primera venta',description:'Una venta',rarity:'common',points:5,rule:'metric',metric:'ventas',threshold:1,active:true}],showTeams:true});
function sheet(date:string,values=[1,1],swap=false){return{sourceName:'qa.xlsx',mode:'accumulated',headers:['id_participante','nombre','fecha_datos','zona_equipo','ventas','calidad'],rows:members.map((m,i)=>({id_participante:m.code,nombre:m.fullName,fecha_datos:date,zona_equipo:swap&&i===0?'Sur':m.zone,ventas:values[i],calidad:i===0?5:1}))};}
function run(date:string,config=settings,past:Publication[]=[],values=[1,1],swap=false){const result=calculatePublication(sheet(date,values,swap),config,members,past,bounds);if(!result.ok)throw Error(result.errors.join('; '));return result;}
function history(r:ReturnType<typeof run>):Publication[]{return[{date:r.projection.dataDate,entries:new Map(r.entries.map(e=>[e.id,e])),projection:r.projection}];}

describe('Portal requirements regressions',()=>{
  it('distinguishes newly earned badges across two publications on the same data date',()=>{
    const first=run('2026-12-02');
    const second=run('2026-12-02',settings,history(first));
    expect(first.projection.newBadgeIds).toEqual(['b']);
    expect(second.projection.newBadgeIds).toEqual([]);
    expect(second.entries[0]!.badges).toHaveLength(1);
  });
  it('removes deleted mission and badge points on the next publication, but keeps deactivated badges',()=>{
    const first=run('2026-12-02');expect(first.entries[0]!.score).toBe(45);
    const inactive=run('2026-12-03',{...settings,missions:[],badges:settings.badges.map(b=>({...b,active:false}))},history(first));
    expect(inactive.entries.every(e=>e.score===15&&e.badges.length===1&&e.missionAwards.length===0)).toBe(true);
    const deleted=run('2026-12-03',{...settings,missions:[],badges:[]},history(first));expect(deleted.entries.every(e=>e.score===10)).toBe(true);
    expect(first.entries[0]!.score).toBe(45);
  });
  it('uses the challenge tie breaker when two people reach a first mission in the same upload',()=>{
    const r=run('2026-12-02',{...settings,badges:[],missions:[{...settings.missions[0]!,kind:'first'}]});
    expect(r.projection.missions[0]!.winners).toEqual([1]);
  });
  it('prioritizes records and overtakes, excludes common badges and one-place climb news',()=>{
    const cfg={...settings,missions:[],badges:[]};const first=run('2026-12-02',cfg,[],[2,1]);
    const second=run('2026-12-03',cfg,history(first),[2,3]);
    expect(second.projection.news.map(n=>n.priority).slice(0,2)).toEqual([6,5]);
    expect(second.projection.news.some(n=>n.priority===2)).toBe(false);
    expect(run('2026-12-02').projection.news.some(n=>n.badgeId)).toBe(false);
  });
  it('uses the imported team identity and calculates teams by average with their streak',()=>{
    const cfg={...settings,missions:[],badges:[]};const first=run('2026-12-02',cfg,[],[2,1]);
    const second=run('2026-12-03',cfg,history(first),[3,2],true);
    expect(second.entries.find(e=>e.id===1)).toMatchObject({zone:'Sur',teamId:'south',teamColor:'#654321'});
    expect(second.projection.teams).toMatchObject([{name:'Sur',average:25,count:2,streak:2}]);
  });
});
