import { describe, expect, it } from 'vitest';
import { parseRefresh, refreshInput, type RefreshArticle } from '@/lib/news-classification';

const mdgArticles: RefreshArticle[] = [
  { id: 'db', url: 'https://db/auf', source: 'Dagbladet', headline: 'Ber dem signere', summary: 'AUF-leder Fawzi Warsame mener MDG bør signere budsjettavtalen.', published_at: '2026-11-28T10:13:44Z', origin: ['Dagbladet'] },
  { id: 'vg', url: 'https://vg/tall', source: 'VG', headline: 'Ap og SV med nye klimatall: Mener MDG tar feil', summary: 'Ap og SV mener MDG tar feil om utslippene.', published_at: '2026-11-28T09:56:09Z', origin: ['VG'] },
  { id: 'ds', url: 'https://ds/ntb', source: 'Dagsavisen', headline: 'Klimaministeren: Budsjettavtalen gir store utslippskutt', summary: 'Klimaministeren mener avtalen gir store utslippskutt.', published_at: '2026-11-28T09:50:16Z', origin: ['NTB'] },
  { id: 'na', url: 'https://na/ntb', source: 'Nettavisen', headline: 'Klimaministeren: Budsjettavtalen gir store utslippskutt', summary: 'Klimaministeren mener avtalen gir store utslippskutt.', published_at: '2026-11-28T05:11:39Z', origin: ['NTB'] },
];
const shaped = refreshInput(mdgArticles);
const counts = new Map([['event', 3]]);
const context = new Map([['event', {
  current: new Map(mdgArticles.slice(0, 3).map(a => [a.id!, shaped.presentation(a)])),
  all: new Map(mdgArticles.map(a => [a.id!, a.url!])),
  angleGroups: shaped.angle_groups,
}]]);

describe('MDG: felles vinkelgrunnlag', () => {
  it('samler Dagsavisen og Nettavisen i samme NTB-vinkel selv om Nettavisen er utenfor tretimersvinduet', () => {
    const group = shaped.angle_groups.find(g => g.origin.includes('NTB'));
    expect(group?.media).toEqual(['Dagsavisen', 'Nettavisen']);
    expect(shaped.current_angles.map(a => a.source)).toEqual(['Dagbladet', 'VG', 'Dagsavisen']);
    expect(shaped.background).toEqual([]);
    expect(shaped.angle_groups).toHaveLength(3);
    expect(new Set(shaped.angle_groups.flatMap(g => g.media)).size).toBe(4);
  });
  it('godtar forventet sammenligning og lagrer de samme gruppemedlemmene', () => {
    const ntb = shaped.angle_groups.find(g => g.origin.includes('NTB'))!;
    const vg = shaped.angle_groups.find(g => g.media[0] === 'VG')!;
    const db = shaped.angle_groups.find(g => g.media[0] === 'Dagbladet')!;
    const angle_summary = 'NTB-overskriften hos Dagsavisen og Nettavisen fremhever klimaministerens påstand om store utslippskutt. VG fremhever Ap og SVs motsvar til MDG, mens Dagbladet løfter frem AUF-lederens oppfordring om å signere avtalen.';
    const result = parseRefresh({ events: [{ id: 'event', title: 'Partiene strides om budsjettavtalens utslippseffekt', angle_summary, angle_group_refs: [{ group_id: ntb.group_id, media: ntb.media }, { group_id: vg.group_id, media: vg.media }, { group_id: db.group_id, media: db.media }], angle_variants: [] }] }, counts, context)[0];
    expect(result?.angle_summary).toBe(angle_summary);
    expect(result?.angle_variants?.find(g => g.id === ntb.group_id)?.article_urls).toEqual(['https://ds/ntb', 'https://na/ntb']);
    expect(result?.angle_group_urls).toContain('https://na/ntb');
  });
  it('avviser en oppdiktet mediekobling uten å lagre en konstruert beskrivelse', () => {
    const ntb = shaped.angle_groups.find(g => g.origin.includes('NTB'))!;
    const vg = shaped.angle_groups.find(g => g.media[0] === 'VG')!;
    const db = shaped.angle_groups.find(g => g.media[0] === 'Dagbladet')!;
    const refs = [{ group_id: ntb.group_id, media: ['Dagsavisen'] }, { group_id: vg.group_id, media: ['VG', 'Nettavisen'] }, { group_id: db.group_id, media: db.media }];
    const result = parseRefresh({ events: [{ id: 'event', title: 'T', angle_summary: 'Dagsavisen fremhever kutt. VG og Nettavisen fremhever motsvar. Dagbladet fremhever signering.', angle_group_refs: refs, angle_variants: [] }] }, counts, context)[0];
    expect(result?.angle_summary).toBeNull();
    expect(result?.angle_group_urls).toEqual([]);
  });
  it('avviser en felles påstand som blander VG med NTB-gruppen selv om referanselisten er korrekt', () => {
    const refs = shaped.angle_groups.map(g => ({ group_id: g.group_id, media: g.media }));
    const result = parseRefresh({ events: [{ id: 'event', title: 'T', angle_summary: 'Dagbladet fremhever AUFs oppfordring. VG, Dagsavisen og Nettavisen fremhever regjeringens utslippskutt.', angle_group_refs: refs, angle_variants: [] }] }, counts, context)[0];
    expect(result?.angle_summary).toBeNull();
    expect(result?.angle_group_urls).toEqual([]);
  });
  it('lar beskrivelsen vente når lagringsgrensen overskrides', () => {
    const refs = shaped.angle_groups.map(g => ({ group_id: g.group_id, media: g.media }));
    const long = `Dagsavisen og Nettavisen fremhever klimaministeren. VG fremhever motsvaret. Dagbladet fremhever oppfordringen. ${'utfyllende '.repeat(30)}`;
    const result = parseRefresh({ events: [{ id: 'event', title: 'T', angle_summary: long, angle_group_refs: refs, angle_variants: [] }] }, counts, context)[0];
    expect(result?.angle_summary).toBeNull();
    expect(result?.angle_group_urls).toEqual([]);
  });
  it('skjuler sammenligningen når all dokumentert presentasjon er felles', () => {
    const same = [mdgArticles[2]!, mdgArticles[3]!];
    const one = refreshInput(same);
    const ctx = new Map([['event', { current: new Map(same.map(a => [a.id!, one.presentation(a)])), all: new Map(same.map(a => [a.id!, a.url!])), angleGroups: one.angle_groups }]]);
    const result = parseRefresh({ events: [{ id: 'event', title: 'T', angle_summary: null, angle_group_refs: [], angle_variants: [] }] }, new Map([['event', 2]]), ctx)[0];
    expect(result?.angle_summary).toBeNull();
    expect(result?.angle_variants).toHaveLength(1);
  });
});

describe('dokumenterte varianter og kreditering', () => {
  const articles: RefreshArticle[] = [
    { id: 'a', url: 'https://a', source: 'Dagsavisen', headline: 'Samme NTB-overskrift', summary: 'Klimaministeren fremhever utslippskutt.', published_at: '2026-11-28T12:00:00Z', origin: ['NTB'] },
    { id: 'b', url: 'https://b', source: 'Nettavisen', headline: 'Samme NTB-overskrift', summary: 'MDG fremhever en konkret økning i utslippene.', published_at: '2026-11-28T11:00:00Z', origin: ['NTB', 'AFP'] },
    { id: 'c', url: 'https://c', source: 'VG', headline: 'En annen overskrift', summary: 'Ap og SV svarer MDG.', published_at: '2026-11-28T10:00:00Z', origin: ['VG'] },
  ];
  it('tillater bare en oppsplitting med lagret belegg og beholder nøyaktig kreditering', () => {
    const input = refreshInput(articles);
    const base = input.angle_groups.find(g => g.origin.includes('NTB'))!;
    const other = input.angle_groups.find(g => !g.origin.includes('NTB'))!;
    const ctx = new Map([['event', { current: new Map(articles.map(a => [a.id!, input.presentation(a)])), all: new Map(articles.map(a => [a.id!, a.url!])), angleGroups: input.angle_groups }]]);
    const result = parseRefresh({ events: [{ id: 'event', title: 'T', angle_summary: null, angle_group_refs: [], angle_variants: [
      { group_id: 'ntb-kutt', article_ids: ['a'], difference_evidence: 'Dagsavisens ingress fremhever klimaministerens utslippskutt.' },
      { group_id: 'ntb-mdg', article_ids: ['b'], difference_evidence: 'Nettavisens ingress fremhever MDGs konkrete motsvar om økte utslipp.' },
      { group_id: other.group_id, article_ids: ['c'], difference_evidence: null },
    ] }] }, new Map([['event', 3]]), ctx)[0];
    expect(result?.angle_variants).toHaveLength(3);
    expect(result?.angle_variants?.find(g => g.id === 'ntb-mdg')).toMatchObject({ article_urls: ['https://b'], origin: ['NTB', 'AFP'], difference_evidence: 'Nettavisens ingress fremhever MDGs konkrete motsvar om økte utslipp.' });
    expect(base.media).toEqual(['Dagsavisen', 'Nettavisen']);
  });
  it('faller tilbake til felles overskriftsvinkel når belegget for oppsplitting mangler', () => {
    const input = refreshInput(articles);
    const other = input.angle_groups.find(g => !g.origin.includes('NTB'))!;
    const ctx = new Map([['event', { current: new Map(articles.map(a => [a.id!, input.presentation(a)])), all: new Map(articles.map(a => [a.id!, a.url!])), angleGroups: input.angle_groups }]]);
    const result = parseRefresh({ events: [{ id: 'event', title: 'T', angle_summary: null, angle_group_refs: [], angle_variants: [
      { group_id: 'a', article_ids: ['a'] }, { group_id: 'b', article_ids: ['b'] }, { group_id: other.group_id, article_ids: ['c'] },
    ] }] }, new Map([['event', 3]]), ctx)[0];
    expect(result?.angle_variants).toHaveLength(2);
    expect(result?.angle_variants?.find(g => g.origin.includes('NTB'))?.article_urls).toEqual(['https://a', 'https://b']);
  });
});
