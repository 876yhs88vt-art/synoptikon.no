import { describe, expect, it } from 'vitest';
import { actionFields, groundedActionLine, markerSpans, normalizeActionLine, parseActionLineResponse } from '@/lib/news-action-line';
import { parseRefresh } from '@/lib/news-classification';
import { rankStoriesInWindow } from '@/lib/news';
describe('documented action lines', () => {
  it('Kushner: uses the leaders as actor and describes their demand, not a completed dismissal', () => {
    const fields={S:'Europeiske ledere',V:'krever',O:'Jared Kushner fjernet'};
    const evidence=[{id:'a1',headline:'Europeiske ledere steiler: - Må fjernes',summary:'Uttalelsene fra Donald Trumps svigersønn, får europeiske ledere til å steile.'}];
    const context=new Map([['kushner',{current:new Map<string,string>(),all:new Map<string,string>(),latestStatus:evidence}]]);
    const parsed=parseRefresh({events:[{id:'kushner',title:'Krav om fjerning av Jared Kushner',...fields,action_refs:['a1']}]},new Map([['kushner',1]]),context)[0]?.action_line;
    expect(parsed).toEqual({subject:'Europeiske ledere',verb_phrase:'krever',object_or_complement:'Jared Kushner fjernet'});
    if (!parsed) throw new Error('Missing Kushner action line');
    expect(actionFields(parsed)).toEqual(fields);
  });
  it('requires all three fields and accepts a documented complement instead of a grammatical object', () => {
    expect(normalizeActionLine({subject:'Grisene',verb:'må avlives',object:''})).toBeNull();
    expect(normalizeActionLine({subject:'Budsjettforhandlingene',verb:'fortsetter',object:'i Stortinget'})).toEqual({subject:'Budsjettforhandlingene',verb_phrase:'fortsetter',object_or_complement:'i Stortinget'});
  });
  it('keeps a proposal as a proposal rather than an adopted agreement', () => {
    const evidence=[{id:'a1',headline:'Netanyahu foreslår rotasjonsavtale',summary:''}];
    const line={subject:'Netanyahu',verb_phrase:'foreslår',object_or_complement:'rotasjonsavtale'};
    expect(groundedActionLine(line,['a1'],evidence)).toEqual(line);
    expect(groundedActionLine({...line,verb_phrase:'vedtar'},['a1'],evidence)).toBeNull();
  });
  it('preserves the parties and concrete point of disagreement', () => {
    const line={subject:'MDG og regjeringspartiene',verb_phrase:'er uenige om',object_or_complement:'utslippseffekten'};
    expect(groundedActionLine(line,['a1'],[{id:'a1',headline:'MDG og regjeringspartiene er uenige om utslippseffekten',summary:''}])).toEqual(line);
  });
  it('requires both uncertainty and police attribution', () => {
    const evidence=[{id:'a1',headline:'Brannen kan være påsatt ifølge politiet',summary:''}];
    const line={subject:'Brannen',verb_phrase:'kan være påsatt',object_or_complement:'ifølge politiet'};
    expect(groundedActionLine(line,['a1'],evidence)).toEqual(line);
    expect(groundedActionLine({...line,verb_phrase:'er påsatt'},['a1'],evidence)).toBeNull();
    expect(groundedActionLine({...line,object_or_complement:''},['a1'],evidence)).toBeNull();
  });
  it('retains future modality', () => {
    const line={subject:'Regjeringen',verb_phrase:'vil foreslå',object_or_complement:'nye tiltak'};
    const evidence=[{id:'a1',headline:'Regjeringen vil foreslå nye tiltak',summary:''}];
    expect(groundedActionLine(line,['a1'],evidence)).toEqual(line);
    expect(groundedActionLine({...line,verb_phrase:'foreslår'},['a1'],evidence)).toBeNull();
  });
  it('accepts passive wording with a concrete final complement', () => {
    expect(normalizeActionLine({subject:'Flere hundre griser',verb:'må avlives',object:'etter gårdsbrann'})).toEqual({subject:'Flere hundre griser',verb_phrase:'må avlives',object_or_complement:'etter gårdsbrann'});
  });
  it('accepts structured fields through event refresh with latest-status references', () => {
    const line={subject:'Netanyahu',verb_phrase:'foreslår',object_or_complement:'rotasjonsavtale'};
    const context=new Map([['e',{current:new Map<string,string>(),all:new Map<string,string>(),latestStatus:[{id:'a1',headline:'Netanyahu foreslår rotasjonsavtale',summary:''}]}]]);
    expect(parseRefresh({events:[{id:'e',title:'Forslag til rotasjonsavtale',...line,action_refs:['a1']}]},new Map([['e',1]]),context)[0]?.action_line).toEqual(line);
  });
  it('rejects invalid fragments and references instead of accepting keyword-shaped output', () => {
    expect(normalizeActionLine({subject:'Griser',verb_phrase:42,object_or_complement:'etter brannen'})).toBeNull();
    expect(normalizeActionLine({subject:'x'.repeat(81),verb_phrase:'avlives',object_or_complement:'etter brannen'})).toBeNull();
    const result=parseRefresh({events:[{id:'e',title:'Gårdsbrann',subject:'Griser',verb:'avlives',object:'etter brannen',action_refs:['unknown'],keywords:['Holmestrand','Griser']}]},new Map([['e',1]]));
    expect(result[0]?.action_line).toBeNull();
    expect(result[0]?.keywords).toBe('HOLMESTRAND · GRISER');
  });
  it('flags a missing field in the main response for a new structured generation', () => {
    const context=new Map([['e',{current:new Map<string,string>(),all:new Map<string,string>(),latestStatus:[{id:'a1',headline:'Budsjettforhandlingene fortsetter i Stortinget',summary:''}]}]]);
    const result=parseRefresh({events:[{id:'e',title:'Budsjettforhandlingene fortsetter',subject:'Budsjettforhandlingene',verb:'fortsetter',object:'',action_refs:['a1']}]},new Map([['e',1]]),context)[0];
    expect(result?.action_line).toBeNull();
    expect(result?.action_retry).toBe(true);
  });
  it('validation catches missing fields and loose keyword lists before storage', () => {
    const evidence=[{id:'a1',headline:'Budsjettforhandlingene fortsetter i Stortinget',summary:''}];
    const expected=new Map([['missing',evidence],['loose',evidence],['valid',evidence]]);
    const parsed=parseActionLineResponse({events:[
      {id:'missing',subject:'Budsjettforhandlingene',verb:'fortsetter',object:'',action_refs:['a1']},
      {id:'loose',keywords:['Budsjettforhandlingene','Stortinget']},
      {id:'valid',subject:'Budsjettforhandlingene',verb:'fortsetter',object:'i Stortinget',action_refs:['a1']},
    ]},expected);
    expect(parsed).toEqual([{id:'valid',action_line:{subject:'Budsjettforhandlingene',verb_phrase:'fortsetter',object_or_complement:'i Stortinget'}}]);
  });
  it('does not display a newer action line in an older archive period', () => {
    const line={subject:'Griser',verb_phrase:'må avlives',object_or_complement:'etter gårdsbrann'};
    const article={url:'a1',source_id:'vg',headline:'Gårdsbrann',event_id:'e',event_role:'aktuell',tone:null,published_at:'2026-11-28T12:00:00Z'};
    const event={id:'e',title:'Gårdsbrann',action_line:line,action_line_at:'2026-11-29T12:00:00Z'};
    expect(rankStoriesInWindow([event],[article],Date.parse('2026-11-28T00:00:00Z'),Date.parse('2026-11-29T00:00:00Z'))[0]?.action_line).toBeNull();
    expect(rankStoriesInWindow([{...event,action_line_at:article.published_at}],[article],Date.parse('2026-11-28T00:00:00Z'),Date.parse('2026-11-29T00:00:00Z'))[0]?.action_line).toEqual(line);
  });
  it('marks only the core word of the subject', () => {
    expect(markerSpans('En bilfører','S')).toEqual({before:'En',mark:'bilfører',after:''});
    expect(markerSpans('Politiet i Vestland','S')).toEqual({before:'',mark:'Politiet',after:'i Vestland'});
    expect(markerSpans('Flere hundre griser','S')).toEqual({before:'Flere hundre',mark:'griser',after:''});
  });
  it('marks the main action and not its auxiliary or trailing preposition', () => {
    expect(markerSpans('er alvorlig skadet','V')).toEqual({before:'er alvorlig',mark:'skadet',after:''});
    expect(markerSpans('er uenige om','V')).toEqual({before:'er',mark:'uenige',after:'om'});
    expect(markerSpans('fortsetter','V')).toEqual({before:'',mark:'fortsetter',after:''});
  });
  it('marks the head of the object and keeps the rest readable', () => {
    expect(markerSpans('etter en ulykke ved Hillevågstunnelet i Stavanger','O')).toEqual({before:'etter en',mark:'ulykke',after:'ved Hillevågstunnelet i Stavanger'});
    expect(markerSpans('i Stortinget','O')).toEqual({before:'i',mark:'Stortinget',after:''});
    expect(markerSpans('nye tiltak','O')).toEqual({before:'nye',mark:'tiltak',after:''});
  });
});