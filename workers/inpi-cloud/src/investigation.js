import { normalize, phonetic } from './domain.js';
import { stage } from '../../../public/comparison-content.js';

// Evidência observada e margem sem avaliação permanecem separadas.
// Os pesos são de triagem interna, não representam probabilidades.
export function priority(score) {
  if (score >= 75) return 'Investigação prioritária';
  if (score >= 50) return 'Investigação recomendada';
  if (score >= 25) return 'Atenção';
  return 'Baixa prioridade';
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0,10) === value;
}

const terms = p => new Set((p.specification || '').split(';').map(normalize).filter(Boolean));
const wordSounds = p => (p.brand || '').split(/[^\p{L}\p{N}]+/u).map(phonetic).filter(s=>s.length>=4);

export function assessMatch(match,a,b,links,asOf) {
  const previous = links.find(e => (e.process===a.number && e.referencedNumbers.includes(b.number))
    || (e.process===b.number && e.referencedNumbers.includes(a.number)));
  const evidence = previous ? 'Indeferimento com citação entre os processos na RPI '+previous.rpi+'.' : '';
  const unscored = (level,reason) => ({level,score:null,maximum:null,evidence,reason});
  if ([a,b].some(p => !p.officialConfirmed || p.stale || p.ownershipNeedsReview || p.refreshWarning))
    return unscored('Inconclusivo','Confira a atualização e a titularidade das duas fichas no INPI.');
  if (match.historical)
    return unscored('Histórico','Confira decisões e eventuais recursos antes de tratar este par como atual.');
  if ([a,b].some(p => stage(p)==='Conferir' || p.expiryNeedsReview ||
    (stage(p)==='Em vigor' && (!validDate(p.expiryDate) || p.expiryDate<asOf))))
    return unscored('Inconclusivo','Confirme a situação e a vigência antes de classificar este par.');

  const factors=[];
  const add=(name,weight,points,reason)=>factors.push({name,weight,points,reason});
  const contains = normalize(a.brand).includes(normalize(b.brand)) || normalize(b.brand).includes(normalize(a.brand));
  add('Nome',25,match.sameName?25:contains?18:0,match.sameName?'nomes iguais':contains?'um nome contém o outro':'grafias diferentes');
  const sound = phonetic(a.brand), other = phonetic(b.brand);
  const syllable = wordSounds(b);
  const shared = wordSounds(a).some(s=>syllable.includes(s));
  const full = sound===other && sound.length>=3;
  add('Som',15,!sound || !other?null:full?15:shared?10:0,!sound || !other?'sem leitura fonética':full?'som coincidente':shared?'termo com som comum':'sem coincidência fonética');
  add('Imagem',15,null,'conferência visual pelo leitor');
  const nice = a.classes?.length && b.classes?.length;
  const same = nice && a.classes.some(c=>b.classes.includes(c));
  add('Classes',12,!nice?null:same?12:match.relatedClasses?6:0,!nice?'classes de Nice não comparáveis':same?'mesma classe de Nice':match.relatedClasses?'afinidade indicativa':'sem afinidade na tabela');
  const left=terms(a),right=terms(b);
  const common=[...left].some(s=>right.has(s));
  add('Itens',8,!left.size || !right.size?null:common?8:0,!left.size || !right.size?'especificação incompleta':common?'item coincidente':'sem item idêntico');
  const dated = [a,b].every(p=>validDate(p.filingDate) && p.filingDate<=asOf);
  const earlier = a.filingDate<b.filingDate?a:b;
  const tie = a.filingDate===b.filingDate;
  add('Anterioridade',10,!dated?null:tie?0:stage(earlier)==='Em vigor'?10:5,
    !dated?'depósito a confirmar':tie?'mesmo dia':'depósito anterior de '+earlier.number);
  const active=[a,b].filter(p=>stage(p)==='Em vigor').length;
  add('Situação',10,active===2?10:active===1?7:4,active===2?'dois vigentes':active===1?'um vigente e um pedido':'dois pedidos');
  add('Decisão',5,previous?5:null,previous?'citação na RPI '+previous.rpi:'sem citação direta confirmada');
  const score=factors.reduce((sum,f)=>sum+(f.points??0),0);
  const maximum=score+factors.reduce((sum,f)=>sum+(f.points===null?f.weight:0),0);
  const level=score<25 && maximum>=25?'Inconclusivo':priority(score);
  return {score,maximum,level,evidence,factors};
}

export function investigate(report) {
  const date=report.generatedAt.slice(0,10);
  const records=report.companies.map(c=>new Map(c.selected.map(p=>[p.number,p])));
  for(const m of report.matches) {
    m.risk=assessMatch(m,records[m.leftCompany].get(m.left),records[m.rightCompany].get(m.right),report.administrativeLinks,date);
  }
  report.matches.sort((a,b)=>(b.risk.score??-1)-(a.risk.score??-1) || Number(a.historical)-Number(b.historical));
  const total=report.pairs.reduce((sum,p)=>sum+p.count,0);
  const partial=report.companies.some(c=>!c.sourceQueryCompleted || c.truncated) || total>report.matches.length;
  const levels={};
  for(const m of report.matches)levels[m.risk.level]=(levels[m.risk.level]||0)+1;
  report.investigation={version:1,partial,total,levels,assessed:report.matches.filter(m=>m.risk.score!==null).length};
  return report;
}
