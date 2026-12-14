import type { ChallengeSettings } from './challenge-settings';

type HistoricalRow = {
  challenge: string; title: string; name: string; participant_id: number; participant_code: string; position: number; score: number;
  ranking_unit: string; scale: number; initial_position: number | null; best_sale: number | null; settings_json: string | null;
};

export async function readChallengeHistory(db: Env['DB'], companyPublicId: string, isCompany: boolean) {
  const { results } = await db.prepare(`WITH latest AS (
    SELECT g.id, g.public_id, g.title, g.ranking_unit, g.value_precision, s.settings_json,
      (SELECT id FROM data_updates WHERE gamification_id = g.id AND status = 'published' ORDER BY id DESC LIMIT 1) AS latest_id,
      (SELECT id FROM data_updates WHERE gamification_id = g.id AND status = 'published' ORDER BY id ASC LIMIT 1) AS initial_id
    FROM gamifications g JOIN companies c ON c.id = g.company_id
    LEFT JOIN challenge_settings s ON s.gamification_id = g.id
    WHERE c.public_id = ? AND g.status = 'closed'
  ), ranked AS (
    SELECT latest.public_id AS challenge, latest.title, latest.ranking_unit, latest.settings_json, p.full_name AS name,
      r.position, r.score_value AS score, CAST('1' || substr('000000', 1, u.value_precision) AS INTEGER) AS scale,
      original.position AS initial_position, json_extract(r.calculation_json, '$.metrics.venta_maxima') AS best_sale,
      ROW_NUMBER() OVER (PARTITION BY latest.id ORDER BY r.position, r.sort_order, r.participant_id) AS display_order,
      r.participant_id, p.participant_code
    FROM latest JOIN data_updates u ON u.id = latest.latest_id
    JOIN participant_results r ON r.update_id = u.id JOIN participants p ON p.id = r.participant_id
    LEFT JOIN participant_results original ON original.update_id = latest.initial_id AND original.participant_id = r.participant_id
  ), candidates AS (
    SELECT ranked.*, MAX(initial_position - position) OVER (PARTITION BY challenge) AS highest_climb,
      MAX(best_sale) OVER (PARTITION BY challenge) AS highest_sale
    FROM ranked
  )
  SELECT * FROM candidates WHERE display_order <= 3
    OR (highest_climb > 0 AND initial_position - position = highest_climb) OR (highest_sale > 0 AND best_sale = highest_sale)
  ORDER BY challenge, display_order`).bind(companyPublicId).all<HistoricalRow & { display_order: number }>();

  type RecordHolder = { title: string; name: string; code: string; challenge: string; value: number; unit: string };
  const podiums: Record<string, Array<{ name: string; code: string; position: number; score: number }>> = {};
  const recordScores = new Map<string, RecordHolder>();
  let bestClimb: RecordHolder | null = null;
  let bestSale: RecordHolder | null = null;
  for (const row of results as Array<HistoricalRow & { display_order: number }>) {
    const settings = row.settings_json ? JSON.parse(row.settings_json) as ChallengeSettings : null;
    const name = isCompany && settings?.anonymousFrom != null && row.position >= settings.anonymousFrom ? `Participante ${row.position}` : row.name;
    const score = row.score / row.scale;
    const code = isCompany ? `p-${row.participant_id}` : row.participant_code;
    const holder = { name, code, challenge: row.challenge };
    if (row.display_order <= 3) (podiums[row.challenge] ??= []).push({ name, code, position: row.position, score });
    if (score > (recordScores.get(row.ranking_unit)?.value ?? -1)) {
      recordScores.set(row.ranking_unit, { ...holder, title: `Mayor puntuación · ${row.ranking_unit}`, value: score, unit: row.ranking_unit });
    }
    const change = (row.initial_position ?? row.position) - row.position;
    if (change > (bestClimb?.value ?? 0)) bestClimb = { ...holder, title: 'Mayor remontada', value: change, unit: 'puestos' };
    if (row.best_sale !== null && row.best_sale > (bestSale?.value ?? 0) && (!isCompany || !settings?.hiddenMetrics.includes('venta_maxima'))) {
      bestSale = { ...holder, title: 'Venta más alta', value: row.best_sale, unit: '€' };
    }
  }
  const {results: awarded}=await db.prepare(`SELECT g.public_id AS challenge,pr.public_id AS prize,pr.name AS title,pr.kind,p.id,p.participant_code,p.full_name,r.position,s.settings_json
    FROM gamifications g JOIN companies c ON c.id=g.company_id JOIN prizes pr ON pr.gamification_id=g.id
    JOIN prize_decisions d ON d.prize_public_id=pr.public_id JOIN json_each(d.winners_json) winner
    JOIN participants p ON p.id=winner.value JOIN participant_results r ON r.participant_id=p.id AND r.update_id=d.update_id
    LEFT JOIN challenge_settings s ON s.gamification_id=g.id
    WHERE c.public_id=? AND g.status='closed' AND pr.kind<>'position'
    AND d.update_id=(SELECT id FROM data_updates WHERE gamification_id=g.id AND status='published' ORDER BY id DESC LIMIT 1)
    ORDER BY g.id,pr.sort_order,p.full_name`).bind(companyPublicId).all<{challenge:string;prize:string;title:string;kind:string;id:number;participant_code:string;full_name:string;position:number;settings_json:string|null}>();
  const specialPrizes:Record<string,Array<{id:string;title:string;kind:string;winners:Array<{name:string;code:string}>}>>={};
  for(const row of awarded){
    const config=row.settings_json?JSON.parse(row.settings_json) as ChallengeSettings:null;
    const list=specialPrizes[row.challenge]??=[];
    let prize=list.find(p=>p.id===row.prize);
    if(!prize){prize={id:row.prize,title:row.title,kind:row.kind,winners:[]};list.push(prize);}
    prize.winners.push({name:isCompany&&config?.anonymousFrom!=null&&row.position>=config.anonymousFrom?`Participante ${row.position}`:row.full_name,code:isCompany?`p-${row.id}`:row.participant_code});
  }
  return { podiums, specialPrizes, records: [...recordScores.values(), ...(bestClimb ? [bestClimb] : []), ...(bestSale ? [bestSale] : [])] };
}
