// Finds profile details in a free-text note, using plain rules. No outside service is involved.
// It is cautious on purpose: it skips anything about someone else, anything denied, and anything about health.
import { readDate } from './import.ts'
import type { Settings } from './settings.ts'

export type Field = 'area' | 'language' | 'email' | 'work_status' | 'interests' | 'family_note' | 'availability' | 'birth_date'
export type Found = { field: Field; value: string }
export const FIELD_NAMES: Record<Field, string> = { area: 'Area', language: 'Language', email: 'Email', work_status: 'Work', interests: 'Interests', family_note: 'Family', availability: 'Suits them', birth_date: 'Birthday' }
/** These join what is already there. The others replace it. */
export const ADDS: Field[] = ['interests', 'family_note']
/** These need the person's permission to keep profile details. */
export const PRIVATE_FIELDS: Field[] = ['work_status', 'interests', 'family_note', 'availability', 'birth_date']

const MUMBAI = 'Airoli, Andheri East, Andheri West, Andheri, Antop Hill, Bandra East, Bandra West, Bandra Kurla Complex, Bandra, Belapur, Bhandup, Bhayandar, Borivali East, Borivali West, Borivali, Breach Candy, Byculla, Chembur, Churchgate, Colaba, Cuffe Parade, Dadar East, Dadar West, Dadar, Dahisar, Dombivli, Fort, Ghatkopar East, Ghatkopar West, Ghatkopar, Girgaon, Goregaon East, Goregaon West, Goregaon, Grant Road, Jogeshwari, Juhu, Kalyan, Kandivali East, Kandivali West, Kandivali, Kanjurmarg, Khar West, Khar, Kharghar, Kurla, Lokhandwala, Lower Parel, Mahalaxmi, Mahim, Malabar Hill, Malad East, Malad West, Malad, Marine Lines, Matunga, Mira Road, Mulund East, Mulund West, Mulund, Navi Mumbai, Nerul, Oshiwara, Panvel, Parel, Pedder Road, Powai, Prabhadevi, Santacruz East, Santacruz West, Santacruz, Sanpada, Sewri, Sion, Tardeo, Thane West, Thane, Vashi, Versova, Vikhroli, Vile Parle East, Vile Parle West, Vile Parle, Wadala, Worli'.split(', ')
const RELATIVE = /\b(husband|wife|spouse|son|sons|daughter|daughters|daughter-in-law|son-in-law|brother|sister|mother|father|parents|grandson|granddaughter|grandchild|grandchildren|grandkids|kids|children|niece|nephew|widow|widowed|widower|family)\b/i
const FRIEND = /\b(friend|friends|neighbou?r|neighbou?rs|cousin|colleague|driver|maid|caretaker)\b/i
const HEALTH = /\b(surgery|operation|operated|hospital|diabet\w*|sugar level|bp|blood pressure|cancer|heart|cardiac|stroke|arthrit\w*|knee|hip replacement|back pain|pain|unwell|sick|ill|illness|disease|medicine|medication|doctor|physio\w*|depress\w*|anxiety|dementia|alzheimer\w*|parkinson\w*|asthma|covid|fever|fracture|injury|injured|wheelchair|hearing aid|cataract|therapy|treatment|dialysis|allerg\w*|disab\w*)\b/i
const NOT = /\b(not|no|never|isn't|isnt|doesn't|doesnt|don't|dont|didn't|didnt|can't|cant|cannot|won't|wont|dislikes?|hates?|avoid|avoids|stopped|gave up|no longer|used to|earlier|previously|formerly)\b/i
const MAYBE = /\b(might|may|maybe|perhaps|planning|plans|thinking|considering|wants? to (move|shift|live)|hoping|looking to (move|shift)|if)\b/i
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const TIME = String.raw`(?:early |late )?(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?s?|weekdays?|weekends?|(?:early |late )?mornings?|afternoons?|evenings?|nights?|(?:after|before|around) \d{1,2}(?::\d{2})? ?(?:am|pm)|\d{1,2}(?::\d{2})? ?(?:am|pm)`
const LINK = String.raw`(?:\s*(?:,|\/|&|-|–|\band\b|\bor\b|\bto\b|\btill\b|\bin the\b|\bon\b|\bat\b)\s*|\s+)`
const TIMES = new RegExp(String.raw`\b(?:${TIME})\b(?:${LINK}\b(?:${TIME})\b)*`, 'i')

/** True when the words so far are about somebody else: "her daughter lives..." but not "lives with her daughter...". */
const someoneElse = (before: string) => [RELATIVE, FRIEND].some(r => [...before.matchAll(new RegExp(r.source, 'gi'))].some(m => !/\b(?:with|has|have|had|widow\w*)\s+(?:[\w'’]+\s+){0,4}$/i.test(before.slice(0, m.index)) && !/^widow/i.test(m[0])))

function place(text: string, s: Settings): string | null {
  const known = [...new Set([...s.lists.areas, ...MUMBAI])].sort((a, b) => b.length - a.length)
  const hit = known.find(a => new RegExp(`^(?:the )?${esc(a)}\\b`, 'i').test(text)); if (!hit) return null
  return s.lists.areas.find(a => a.toLowerCase() === hit.toLowerCase()) ?? hit
}
function likes(text: string): string[] {
  text = text.split(/\b(?:but|because|since|so|who|which|whenever|when|though|with her|with his|and (?:he|she|they|is|has|was|lives?|stays?|works?|prefers?|speaks?|wants?|would|will|can|asked|said))\b/i)[0]
  text = text.split(/[,;]\s*(?:(?:he|she|they|and|but)\s+)*(?:prefers?|speaks?|lives?|stays?|works?|wants?|moved|moving|retired|free|available|can|cannot|is|has|was|will|would|does|not|no)\b/i)[0] // "loves chess, prefers mornings": the second half is a new thought
  return text.split(/\s*(?:,|;|&|\/|\band\b|\bor\b)\s*/i).map(x => x.trim().replace(/^(?:to |also |both |playing |doing |attending |joining |going (?:to|for) |learning |watching |listening to |the |a |an |our |some |more |all |any |other |things like |stuff like |activities like |events like |very much |really )+/gi, '').replace(/\s+(?:a lot|very much|the most|too|as well|events?|sessions?|activities|classes)$/i, '').replace(/[."'!?]+$/, '').trim())
    .filter(x => x.length > 2 && x.split(/\s+/).length <= 4 && !/\d/.test(x) && !new RegExp(`^(?:${TIME})$`, 'i').test(x) && !/^(it|that|this|them|us|everything|anything|something|people|event|events|the community|call|information|details|know|join|come|meet|talk)\b/i.test(x) && !/\b(call|callback|price|refund|payment|membership|discount)\b/i.test(x))
}

export function readNote(note: string, s: Settings): Found[] {
  const out: Found[] = [], one = (field: Field, value: string | null | undefined) => { if (value && !out.some(o => o.field === field && (!ADDS.includes(field) || o.value.toLowerCase() === value.toLowerCase()))) out.push({ field, value }) }
  const mail = note.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0]; if (mail && !RELATIVE.test(note.split(/[\n;]|\. /).find(l => l.includes(mail)) ?? '')) one('email', mail.toLowerCase())
  const sentences = note.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ').replace(/\b(mr|mrs|ms|dr|smt|shri)\./gi, '$1').split(/[\n;!?]+|\.(?:\s|$)/).map(x => x.trim()).filter(Boolean)
  for (const sentence of sentences) {
    // "Area: Juhu" and similar labels are taken at their word.
    const label = sentence.match(/^(area|location|interests?|hobbies|hobby|likes|work|occupation|language|family|birthday|dob|date of birth|availability|available|timing|suits)\s*[:=–-]\s*(.+)$/i)
    if (label) {
      const k = label[1].toLowerCase(), v = label[2].trim()
      if (HEALTH.test(v)) continue
      if (/area|location/.test(k)) one('area', place(v, s) ?? cap(v.slice(0, 60)))
      else if (/interest|hobb|likes/.test(k)) likes(v).forEach(x => one('interests', x))
      else if (/work|occup/.test(k)) one('work_status', s.lists.work.find(w => w.toLowerCase() === v.toLowerCase()) ?? cap(v.slice(0, 80)))
      else if (k === 'language') one('language', s.lists.languages.find(l => v.toLowerCase().includes(l.toLowerCase())) ?? cap(v.slice(0, 40)))
      else if (k === 'family') one('family_note', cap(v.slice(0, 200)))
      else if (/birth|dob/.test(k)) one('birth_date', past(readDate(v)))
      else one('availability', cap(v.slice(0, 120)))
      continue
    }
    // Likes are read from the whole sentence, because a list has commas in it.
    const like = /\b(?:likes?|loves?|enjoys?|interested in|fond of|keen on|passionate about|into|hobbies (?:are|include)|hobby is|(?:would (?:like|love)|wants?|keen) to (?:try|join|learn|play|do|attend))\s+(.+)$/i.exec(sentence)
    if (like) {
      const before = sentence.slice(0, like.index).split(/,|\bbut\b/i).at(-1)!, near = before.split(/\band\b/i).at(-1)!
      if (!someoneElse(before) && !NOT.test(near) && !HEALTH.test(sentence)) likes(like[1]).forEach(x => !NOT.test(x) && !RELATIVE.test(x) && one('interests', cap(x)))
    }
    for (const part of sentence.split(/,|\bbut\b/i)) { let theirs = false, kinText = ''
    for (const clause of part.split(/\band (?=(?:he|she|they|is|has|lives?|stays?|works?|prefers?|speaks?|likes?|loves?|enjoys?|retired|moved|her|his|son|daughter|wife|husband|not|can|cannot|available|free)\b)/i).map(x => x.trim()).filter(Boolean)) {
      if (HEALTH.test(clause)) continue
      const carried = theirs, kin = clause.search(RELATIVE), about = (i: number) => carried || someoneElse(clause.slice(0, i)) // "and" keeps talking about the same person
      theirs ||= someoneElse(clause); if (kin >= 0 || (carried && kinText)) kinText = kinText ? kinText + ' and ' + clause : clause
      const home = /\b(?:lives?|living|stays?|staying|resid(?:es?|ing|ent)|based|(?:moved|shifted|relocated)(?: from .+?)?(?= to\b)|settled|house|home|flat)\b/i.exec(clause)
      if (home && !about(home.index) && !NOT.test(clause) && !MAYBE.test(clause)) for (const m of clause.slice(home.index).matchAll(/\b(?:in|at|near|to|of|from)\s+/gi)) { const p = /from/i.test(m[0]) && /\bto\b/i.test(clause) ? null : place(clause.slice(home.index + m.index! + m[0].length), s); if (p) { one('area', p); break } }
      const job = /\b(retired|still working|working|works|homemaker|housewife|runs? (?:a|an|his|her|their)?\s*(?:own |small |family )?(?:business|shop|company|firm)|own business|consult(?:s|ing|ant))\b/i.exec(clause)
      if (job && !about(job.index) && !NOT.test(clause) && !MAYBE.test(clause)) { const j = job[1].toLowerCase(), w = (r: RegExp, d: string) => s.lists.work.find(x => r.test(x)) ?? d; one('work_status', /retired/.test(j) ? w(/retired/i, 'Retired') : /home|house/.test(j) ? w(/home/i, 'Homemaker') : /business|shop|company|firm/.test(j) ? w(/business/i, 'Runs a business') : /consult/.test(j) ? w(/consult/i, 'Consulting') : /\bworks? (?:well|fine|for (?:her|him|them|me))\b/i.test(clause) ? '' : w(/^working/i, 'Working')) }
      const talk = /\b(?:speaks?|talks?|comfortable (?:in|with)|prefers?(?: to (?:speak|talk)(?: in)?)?|call(?:ed)? (?:her|him|them) in|conversation in)\b/i.exec(clause), tongue = talk && s.lists.languages.find(l => new RegExp(`\\b${esc(l)}\\b`, 'i').test(clause.slice(talk.index)))
      if (tongue && !about(talk.index) && !NOT.test(clause)) one('language', tongue)
      const free = /\b(?:prefers?|available|free|suits?|convenient|comfortable|can (?:only )?(?:come|attend|join|make it)|works? (?:best|well|for)|only|not|can't|cannot|busy|no)\b/i.exec(clause), when = free && TIMES.exec(clause)
      if (when && !about(free.index) && !/\b(call(?:ed)?|call back|callback|remind|follow up|came|attended|was)\b/i.test(clause)) { const v = (/\b(?:not|can't|cant|cannot|busy|no|avoid)\b/i.test(clause) ? 'Not ' + when[0].toLowerCase() : cap(when[0])), old = out.find(o => o.field === 'availability'); if (old) old.value += '; ' + (v.startsWith('Not') ? v[0].toLowerCase() + v.slice(1) : v); else one('availability', v) }
      const born = /\b(?:birthday|born|dob|date of birth)\b[^\d]*(.+)$/i.exec(clause); if (born && !about(born.index)) one('birth_date', past(readDate(born[1].trim())))
    }
    if (kinText.split(/\s+/).length > 1) one('family_note', cap(kinText.slice(0, 160))) }
  }
  return out
}
const past = (d: string | null) => (d && d < new Date().toISOString().slice(0, 10) ? d : null)
