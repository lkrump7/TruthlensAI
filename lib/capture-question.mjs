import { visibleCaptureText } from './capture-text.mjs';

const COMMON = new Set('a about accurate an and are as at billboard book by camera can capture claim clip correct did do does false for from he i image in is it its me meeting of on or photo recording say she sign speaker said tell text that the their them they this true video was were what which who with would you'.split(' '));

function words(value) {
  return new Set((String(value).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((word) => !COMMON.has(word)));
}

function matches(query, items) {
  const ranked = items.map((item) => {
    const terms = words(item.text);
    return { item, score: [...query].filter((term) => terms.has(term)).length };
  }).sort((a, b) => b.score - a.score);
  return ranked.filter(({ score }) => score > 0 && score === ranked[0]?.score).map(({ item }) => item);
}

function excerpt(page, speechOnly) {
  const text = String(page.text || '');
  const timestamp = text.match(/^\[([\d:]+)/)?.[1];
  const atSec = timestamp?.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  const speech = text.match(/\bSpeech: ([\s\S]*?)(?:\s+Visual:|$)/)?.[1]?.trim();
  return { page: page.page, text: speechOnly ? speech || '' : text, ...(atSec === undefined ? {} : { atSec }) };
}

export function groundCaptureQuestion(doc, question) {
  const query = words(question);
  const pages = doc.sourcePages || [];
  const asksForSpeech = /\b(?:what|when|where|who)\b.+\b(?:say|said|mention|mentioned|discuss|discussed|talk|talked)\b/i.test(question) && !/\b(?:true|false|verify|fact.check)\b/i.test(question);
  if (doc.kind === 'image' && (asksForSpeech || /^read\b/i.test(question))) {
    const excerpts = pages.flatMap(({ page, text }) => {
      const visible = visibleCaptureText(text);
      return visible ? [{ page, text: visible }] : [];
    });
    return { kind: excerpts.length ? 'quote' : 'unclear', excerpts };
  }
  if (asksForSpeech && (doc.kind === 'audio' || doc.kind === 'video')) {
    const excerpts = matches(query, pages.map((page) => excerpt(page, true)).filter((page) => page.text)).slice(0, 3);
    return excerpts.length ? { kind: 'quote', excerpts } : { kind: 'unclear', excerpts: [] };
  }
  const claims = (doc.claims || []).filter((claim) => {
    const fromCapture = claim.source === 'auto' || claim.source === 'reader-pick';
    return fromCapture && !claim.dismissed && !/\[unreadable\]/i.test(claim.text);
  });
  const candidates = query.size ? matches(query, claims) : claims;
  const context = (claim) => pages.filter((page) => page.page === claim.page || claim.pages?.includes(page.page)).slice(0, 3).map((page) => excerpt(page, false));
  if (candidates.length === 1) return { kind: 'check', claim: candidates[0], excerpts: context(candidates[0]) };
  if (candidates.length > 1) return { kind: 'choose', candidates: candidates.slice(0, 8).map(({ id, text, page, pages: claimPages }) => ({
    id, text, excerpts: context({ page, pages: claimPages }),
  })) };
  return { kind: 'unclear', excerpts: matches(query, pages).slice(0, 3).map((page) => excerpt(page, false)) };
}
