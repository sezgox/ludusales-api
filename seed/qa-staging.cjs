/* Generates an isolated, insert-only QA fixture. Never executes SQL or deploys.
   Apply only to ludusales-db-staging after reviewing the manifest. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(root, 'node_modules/typescript'));
Module._extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, filename);
const { calculatePublication } = require('../src/challenge-calculation.ts');
const { parseChallengeSettings } = require('../src/challenge-settings.ts');
const out = path.resolve(root, '../revision-2026-12-14/qa-private');
fs.mkdirSync(out, { recursive: true });
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replaceAll("'", "''") + "'";
const json = v => q(JSON.stringify(v));
const uid = n => `82141226-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sql = ['-- QA 82 requirements. INSERT OR IGNORE only; fixed namespace. Staging database ONLY.'];
const credentialsPath = path.join(out, 'access.json');
const credentials = fs.existsSync(credentialsPath) ? JSON.parse(fs.readFileSync(credentialsPath)) : {};
const names = ['Alejandro García','Lucía Martínez','Javier Rodríguez','Carmen Jiménez','Álvaro Pérez','Marta Ruiz','Daniel Hernández','Isabel Torres','Hugo Álvarez','Paula Sánchez','Sergio Ortega','Elena Muñoz','Adrián Castro','Claudia Ramos','Nicolás Gutiérrez','Ana Beltrán','Beatriz Alonso','Carlos Díaz','Diana León','Eva Sanz','Felipe Vidal','Gloria Soler','Helena Costa','Iván Gil'];
const zones = ['Madrid','Barcelona','Valencia','Sevilla'];
const colors = ['#1e7a3c','#2563a6','#924db5','#b55b24'];
const metrics = [
  {key:'ventas_cerradas',label:'Ventas cerradas',kind:'sum',integer:true},
  {key:'ventas_estrategicas',label:'Producto estratégico',kind:'sum',integer:true},
  {key:'encuestas_5_estrellas',label:'Encuestas de 5 estrellas',kind:'sum',integer:true},
  {key:'satisfaccion_media',label:'Satisfacción',kind:'latest',integer:false},
  {key:'importe_vendido',label:'Importe vendido',kind:'sum',integer:false},
  {key:'venta_maxima',label:'Venta máxima',kind:'max',integer:false},
];
const badgeRules = ['metric','points','streak','position','climb','minimums','missions','hold','first1','weekly','leader','record','zone','duel','played','won','manual'];
const titles = ['Primera venta','Imparable','En racha','En el podio','Remontada','Calidad garantizada','Explorador de misiones','Resistencia','Salida ganadora','Semana a semana','Especialista','Récord de venta','Equipo campeón','Adelantamiento','Veterano','Campeón recurrente','Reconocimiento especial'];
const thresholds = [1,300,6,3,2,0,2,3,0,0,1,1,0,100,3,3,0];
const icons = ['zap','rocket','flame','trophy','trending-up','shield-check','target','clock','flag','trending-up','gem','crown','users','swords','star','trophy','award'];
const manifests = [];
function settings(mode, start, end) {
  const mission=(id,title,kind,metric,threshold,a,b,reward,featured=false)=>({id,title,description:`Objetivo QA: ${threshold} ${metrics.find(m=>m.key===metric)?.label??metric}.`,kind,metric,threshold,start:a,end:b,reward,featured});
  return parseChallengeSettings({
    pointsName:'Ludu Points',simulatorExample:{ventas_cerradas:6,ventas_estrategicas:2,encuestas_5_estrellas:3},
    dataIssueInstructions:'Avisa a tu responsable comercial, indicando tu nombre, fecha de datos y valor a corregir. Se revisa en la siguiente actualización.',
    rankingMode:mode,metrics,rules:[
      {metric:'ventas_cerradas',label:'Ventas cerradas',rate:10,multiplier:null},
      {metric:'ventas_estrategicas',label:'Bonus de producto estratégico',rate:10,multiplier:1.5},
      {metric:'encuestas_5_estrellas',label:'Encuestas de 5 estrellas',rate:5,multiplier:null},
    ],minimums:[{metric:'satisfaccion_media',operator:'>=',value:3.5,label:'Satisfacción mínima de 3,5'},{metric:'importe_vendido',operator:'>=',value:300,label:'Facturación mínima de 300 €'}],
    tieBreakers:['ventas_cerradas','satisfaccion_media'],streak:{length:3,points:8},goalMetric:'importe_vendido',
    missions:[
      mission('first','El sprint de apertura','first','ventas_cerradas',5,start,'2026-12-01',30),
      mission('most','Quien más venda','most','ventas_cerradas',1,start,'2026-12-10',40),
      mission('all','Objetivo estratégico','all','ventas_estrategicas',3,'2026-12-10','2026-12-21',30,true),
      mission('collective','La fuerza del equipo','collective','ventas_cerradas',40,'2026-12-10','2026-12-21',20,true),
      mission('zones','Duelo de zonas','zones','ventas_cerradas',1,'2026-12-10','2026-12-21',35),
      mission('upcoming','La última milla','all','encuestas_5_estrellas',5,'2026-12-22',end,25),
    ],
    badges:badgeRules.map((rule,i)=>({id:rule,title:titles[i],description:`Consigue «${titles[i]}». Regla de prueba ${rule}.`,rarity:['common','rare','epic','legendary'][i%4],points:[5,10,25,50][i%4],rule,metric:rule==='record'?'venta_maxima':['leader','metric'].includes(rule)?'ventas_cerradas':'',threshold:thresholds[i],active:true,icon:icons[i],scope:rule==='climb'?'challenge':'update',consecutive:3})),
    milestones:[{id:'half',percentage:50,points:10,reward:'Desayuno de equipo'},{id:'goal',percentage:100,points:20,reward:'Celebración del reto'}],
    duels:[{id:'duel1',title:'Duelo comercial',round:'Semifinal',format:'solo',left:['qa-01'],right:['qa-06'],leftFrom:'',rightFrom:'',metric:'ventas_cerradas',start:'2026-12-10',end:'2026-12-21',stake:'Orgullo comercial',useZone:false}],
    mode:'accumulated',columns:{},showTeams:mode!=='individual',showDuels:true,showPhotos:true,anonymousFrom:null,hiddenMetrics:mode==='individual'?['importe_vendido']:['venta_maxima'],tvInterval:9,tvLimit:10,updateDays:[1,3,5],
  });
}
function sheet(roster,date,tick) {
  return {sourceName:`QA-${date}.xlsx`,mode:'accumulated',allowDecreases:false,headers:['id_participante','nombre','fecha_datos','zona_equipo',...metrics.map(m=>m.key)],rows:roster.filter(m=>m.active).map((m,index)=>{
    const n=index>=22?22:index;
    const sales = Math.max(0,28-n)+tick*(index===5?5:index<5?2:1);
    return {id_participante:m.code,nombre:m.fullName,fecha_datos:date,zona_equipo:m.zone,ventas_cerradas:sales,ventas_estrategicas:Math.floor(tick*(n%3+1)/2),encuestas_5_estrellas:Math.floor(tick/2),satisfaccion_media:index===19?3:index===20?3.5:4.2,importe_vendido:index===21?200:(40-n)*40+tick*50,venta_maxima:150+tick*(index===5?85:10)+Math.max(0,24-n)};
  })};
}
for (const [variant,mode] of ['both','individual','teams'].entries()) {
  const company=10001+variant, companyPublicId=uid(company), challenge=10101+variant;
  credentials[mode]??=crypto.randomBytes(20).toString('hex');
  const hash=crypto.createHash('sha256').update(credentials[mode]).digest('base64url');
  sql.push(`INSERT OR IGNORE INTO companies(id,public_id,name) VALUES(${company},${q(companyPublicId)},${q('QA 82 · '+({both:'Completo',individual:'Individual',teams:'Equipos'}[mode]))});`);
  sql.push(`INSERT OR IGNORE INTO users(public_id,role,display_name,access_code_hash,company_id) VALUES(${q(uid(company+1000))},'company','QA 82',${q(hash)},${company});`);
  const roster=names.map((fullName,i)=>({id:20001+variant*100+i,code:`qa-${String(i+1).padStart(2,'0')}`,fullName,zone:zones[i%4],active:true,teamId:uid(company*10+i%4),teamColor:colors[i%4],teamImageKey:'qa82/team.webp',played:variant===0?3:0,won:i===0&&variant===0?3:0,manualBadgeIds:i===5?['manual']:[]}));
  for(let i=0;i<4;i++)sql.push(`INSERT OR IGNORE INTO company_teams(public_id,company_id,name,color) VALUES(${q(uid(company*10+i))},${company},${q(zones[i])},${q(colors[i])});`);
  for(const member of roster)sql.push(`INSERT OR IGNORE INTO participants(id,company_id,participant_code,full_name) VALUES(${member.id},${company},${q(member.code)},${q(member.fullName)});`);
  const challenges=variant===0?[{id:challenge,closed:false},...Array.from({length:3},(_,i)=>({id:10201+i,closed:true,month:i+8}))]:[{id:challenge,closed:false}];
  for(const c of challenges){
    const start=c.closed?`2026-${String(c.month).padStart(2,'0')}-01`:'2026-11-16';
    const end=c.closed?`2026-${String(c.month).padStart(2,'0')}-28`:'2027-01-15';
    const title=c.closed?`QA · Histórico ${c.month}`:`QA · Reto ${mode==='both'?'completo':mode==='teams'?'por equipos':'individual'}`;
    const config=settings(mode,'2026-11-16','2027-01-15');
    config.badges[0].active=false;
    if(c.closed){config.missions=config.missions.map(m=>({...m,start,end}));config.duels=[];}
    const closedAt=c.closed?end+'T18:00:00Z':null;
    const goal=c.closed?10000:50000;
    sql.push(`INSERT OR IGNORE INTO gamifications(id,public_id,company_id,title,description,start_at,end_at,goal_value,value_precision,goal_unit,ranking_unit,status,outcome,closed_at,actual_end_at,tv_enabled,ranking_field_headers_json) VALUES(${c.id},${q(uid(c.id))},${company},${q(title)},'<p>Reto comercial de QA con datos ficticios. Ventas, calidad, misiones y trabajo en equipo.</p>',${q(start)},${q(end)},${goal},0,'€','Ludu Points',${q(c.closed?'closed':'active')},${q(c.closed?'achieved':'pending')},${q(closedAt)},${q(closedAt)},1,'["Zona"]');`);
    sql.push(`INSERT OR IGNORE INTO challenge_settings(gamification_id,settings_json,revision) VALUES(${c.id},${json(config)},${q(uid(c.id+100000))});`);
    for(const m of roster)sql.push(`INSERT OR IGNORE INTO challenge_members(gamification_id,participant_id,zone,active,team_id,role) VALUES(${c.id},${m.id},${q(m.zone)},1,${q(m.teamId)},'Comercial');`);
    sql.push(`INSERT OR IGNORE INTO manual_badge_awards(gamification_id,participant_id,badge_id) VALUES(${c.id},${roster[5].id},'manual');`);
    const past=[];
    const dates=c.closed?[start,end]:['2026-11-16','2026-11-19','2026-11-23','2026-11-26','2026-11-30','2026-12-03','2026-12-07','2026-12-10','2026-12-12','2026-12-14'];
    let result;
    for(const [tick,date] of dates.entries()){
      const currentRoster=c.closed?roster.map(m=>({...m,played:c.month-8,won:m.code==='qa-01'?c.month-8:0})):roster;
      const currentSettings={...config,badges:config.badges.map(b=>b.id==='metric'?{...b,active:tick<5}:b)};
      result=calculatePublication(sheet(roster,date,tick),currentSettings,currentRoster,past,{start,end,precision:0,today:'2026-12-14',closed:c.closed&&tick===dates.length-1,goal});
      if(!result.ok)throw Error(result.errors.join('; '));
      const updateId=`qa82-${c.id}-${tick}`;
      sql.push(`INSERT OR IGNORE INTO data_updates(public_id,gamification_id,published_at,value_precision,field_headers_json,data_date,import_mode,source_name,projection_json) VALUES(${q(updateId)},${c.id},${q(date+'T09:00:00.000Z')},0,'["Zona"]',${q(date)},'accumulated',${q(result.input.sourceName)},${json(result.projection)});`);
      result.entries.forEach((e,i)=>sql.push(`INSERT OR IGNORE INTO participant_results(update_id,participant_id,score_value,position,custom_fields_json,calculation_json,sort_order) SELECT id,${e.id},${e.score},${e.position},${json({Zona:e.zone})},${json(e)},${i} FROM data_updates WHERE public_id=${q(updateId)};`));
      past.unshift({date,entries:new Map(result.entries.map(e=>[e.id,e])),projection:result.projection});
    }
    for(const e of result.entries)sql.push(`INSERT OR IGNORE INTO rankings(gamification_id,participant_id,score_value,custom_fields_json) VALUES(${c.id},${e.id},${e.score},${json({Zona:e.zone})});`);
    const prizeDefs=[['position','Escapada de fin de semana',1,''],['position','Experiencia gastronómica',2,''],['position','Tarjeta regalo',3,''],['milestone','Club de los 500',null,'500'],['zone','Equipo ganador',null,''],['special','Mayor remontada',null,'improved'],['raffle','Sorteo entre elegibles',null,'']];
    prizeDefs.forEach(([kind,name,position,parameter],i)=>sql.push(`INSERT OR IGNORE INTO prizes(public_id,gamification_id,name,sort_order,ranking_position,kind,description,parameter) VALUES(${q(uid(c.id*10+i))},${c.id},${q(name)},${i},${q(position)},${q(kind)},'Premio de QA. Datos ficticios.',${q(parameter)});`));
    manifests.push({company:companyPublicId,challenge:uid(c.id),title,mode,closed:c.closed,publications:dates.length,participants:roster.length,badges:config.badges.length,missions:config.missions.length,last:result.entries.slice(0,3).map(e=>({code:e.code,score:e.score,position:e.position})),maxStreak:Math.max(...result.entries.map(e=>e.streak)),missionStates:result.projection.missions.map(m=>({id:m.id,status:m.status,winners:m.winners.length})),earnedRules:[...new Set(result.entries.flatMap(e=>e.badges.map(b=>b.id)))]});
    if(!c.closed){fs.writeFileSync(path.join(out,`${mode}-next-input.json`),JSON.stringify(sheet(roster,'2026-12-14',10),null,2));}
  }
}
fs.writeFileSync(credentialsPath,JSON.stringify(credentials,null,2));
fs.writeFileSync(path.join(out,'seed.sql'),sql.join('\n'));
fs.writeFileSync(path.resolve(out,'../qa-manifest.json'),JSON.stringify(manifests,null,2));
console.log(`Generated ${manifests.length} challenges, ${sql.length} insert-only statements. SQL and access codes in private output; no remote action performed.`);
