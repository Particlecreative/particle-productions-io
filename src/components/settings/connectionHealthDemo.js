// Made-up answers for the local preview of Connection health (the names come from backend/src/lib/health/checks.js).
const GROUPS = [{"id":"work","label":"Tickets and files"},{"id":"team","label":"Messages and team"},{"id":"ai","label":"AI"},{"id":"data","label":"Ads, TV and rates"},{"id":"cp","label":"CP itself"}];
const CHECKS = [
  {"id":"monday","group":"work","name":"Monday","what":"Studio, tickets, Time tracking, new tickets","needs":"CP needs a new Monday key on the server.","fix":null,"says":null},
  {"id":"monday_captain","group":"work","name":"Monday: Captain Caption","what":"His notes on tickets","needs":"CP needs a new Captain Monday key on the server.","fix":null,"says":null},
  {"id":"frameio","group":"work","name":"Frame.io","what":"Videos in Creative Weekly, Studio and My reel","needs":"Connect Frame.io again.","fix":{"label":"Open Creative Weekly","to":"/creative-reports"},"says":null},
  {"id":"frameio_captain","group":"work","name":"Frame.io: Captain Caption","what":"Checking videos and leaving comments","needs":"Connect his Frame.io again.","fix":{"label":"Open the Captain’s settings","to":"/captain?tab=settings"},"says":null},
  {"id":"figma","group":"work","name":"Figma","what":"Captain Caption on designs, and Swipe","needs":"CP needs a new Figma key on the server.","fix":null,"says":"Key good until about 7 Feb"},
  {"id":"dropbox","group":"work","name":"Dropbox","what":"Ticket folders, Brand kit, backups","needs":"Connect Dropbox again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"13% full"},
  {"id":"drive","group":"work","name":"Google Drive","what":"Contracts, invoices, script pictures","needs":"Connect Google again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":null},
  {"id":"gmail","group":"team","name":"Gmail","what":"Finance e-mails, contracts, the TV agency’s reports","needs":"Connect Google again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":null},
  {"id":"slack","group":"team","name":"Slack","what":"Alerts and direct messages","needs":"CP needs a new Slack key on the server.","fix":{"label":"Open the Slack app","href":"https://api.slack.com/apps"},"says":null},
  {"id":"bamboohr","group":"team","name":"BambooHR","what":"Clock in and out, time off, timesheets","needs":"Paste a new BambooHR key.","fix":{"label":"Open Studio connections","to":"/studio?tab=connections"},"says":"24 people"},
  {"id":"team_monday","group":"team","name":"The team’s Monday sign-ins","what":"Tickets go out under each person’s own name","needs":"They connect again from their profile menu in CP.","fix":null,"says":"11 connected, 2 never did"},
  {"id":"claude","group":"ai","name":"Claude","what":"Medium, script reading, briefs, Captain Caption","needs":"CP needs a new Claude key on the server.","fix":{"label":"Open Claude billing","href":"https://console.anthropic.com/settings/billing"},"says":null},
  {"id":"gemini","group":"ai","name":"Gemini","what":"Captain Caption watching videos","needs":"CP needs a new Gemini key on the server.","fix":{"label":"Open Google AI Studio","href":"https://aistudio.google.com/billing"},"says":null},
  {"id":"higgsfield","group":"ai","name":"Higgsfield","what":"Script pictures and Swipe","needs":"Connect Higgsfield again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"1,480 credits left"},
  {"id":"elevenlabs","group":"ai","name":"ElevenLabs","what":"Voices in Scripts","needs":"CP needs a new ElevenLabs key on the server.","fix":null,"says":null},
  {"id":"afterlife","group":"data","name":"AfterLife","what":"Ads Library, winners in Medium, On Air","needs":"CP needs a new AfterLife key on the server.","fix":null,"says":null},
  {"id":"brain_tv","group":"data","name":"Particle Brain: TV numbers","what":"On Air, copied every hour","needs":"CP needs a new Particle Brain key on the server.","fix":null,"says":"Last 31 Dec, 13:25"},
  {"id":"tv_mail","group":"data","name":"TV agency reports","what":"On Air, read from Gmail every day at 17:00","needs":"Connect Google again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"Last 30 Dec, 21:00"},
  {"id":"upspring","group":"data","name":"Upspring","what":"Market Watch and competitor ads in Medium","needs":"Connect Upspring again.","fix":{"label":"Open Medium","to":"/medium"},"says":null},
  {"id":"fx","group":"data","name":"Bank of Israel","what":"Dollar rate for budgets","needs":null,"fix":null,"says":"Rate of 30 Dec"},
  {"id":"tmdb","group":"data","name":"TMDB","what":"The film still for the line of the day","needs":"Paste a new TMDB key.","fix":{"label":"Open Studio connections","to":"/studio?tab=connections"},"says":null},
  {"id":"captain_worker","group":"cp","name":"Captain Caption and Medium","what":"The part of CP that checks files, writes briefs and sends notifications","needs":"It has to be restarted on the server.","fix":null,"says":"Running"},
  {"id":"swipe_worker","group":"cp","name":"Swipe","what":"The part of CP that makes ad drafts","needs":"It has to be restarted on the server.","fix":null,"says":"Running"},
  {"id":"backup_db","group":"cp","name":"CP’s nightly backup","what":"Every night at 03:30, to Dropbox","needs":"Connect Dropbox again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"Made 31 Dec, 350 MB, locked"},
  {"id":"backup_files","group":"cp","name":"Google Drive backup","what":"Every night at 21:00, to Dropbox","needs":"Connect Google and Dropbox again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"Last 30 Dec, 21:06"},
  {"id":"mail_out","group":"cp","name":"Finance e-mails","what":"Waiting to go out, or given up on","needs":null,"fix":{"label":"Open Finance","to":"/finance"},"says":"Nothing waiting"},
  {"id":"library","group":"cp","name":"TV Library","what":"The TV Commercials sheet (every 15 minutes) and the digital versions (hourly)","needs":"Connect Google again.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"Last 31 Dec, 13:45"},
  {"id":"disk","group":"cp","name":"Server space","what":"Room for files, backups and updates","needs":"Old files on the server have to be cleaned.","fix":null,"says":"35 GB free of 51"},
  {"id":"vault","group":"cp","name":"Locked passwords and keys","what":"CP can open the connections it keeps","needs":"The recovery key has to go back on the server.","fix":{"label":"Open Integrations","to":"/settings?tab=integrations"},"says":"43 locked"},
];
const back = (min) => new Date(Date.now() - min * 60000).toISOString();

export function demoHealth() {
  const demo = new URLSearchParams(window.location.search).get('demo');   // down: problems · warn: two things to do
  const bad = demo === 'down';
  const checks = CHECKS.map(({ needs, fix, ...c }) => ({ ...c, state: 'ok', fix: null, trying: false, since: back(9000), checked_at: back(3), detail: null, ...(bad && c.id === 'frameio' ? { state: 'down', says: needs, fix, since: back(95), detail: '401 Unauthorized' } : {}),
    ...(bad && c.id === 'higgsfield' ? { state: 'warn', says: 'Only 140 credits left' } : {}), ...(bad && c.id === 'afterlife' ? { trying: true } : {}),
    ...(demo === 'warn' && c.id === 'slack' ? { state: 'warn', says: 'Can’t send the team direct messages. The Slack app needs the permission users:read.email.', fix } : {}),
    ...(demo === 'warn' && c.id === 'backup_db' ? { state: 'warn', says: 'Made 31 Dec, but not locked. Save the recovery key to lock the next ones.', fix } : {}) }));
  return { groups: GROUPS, checks, past: bad ? [{ name: 'Frame.io', kind: 'refused', started_at: back(95), ended_at: null }, { name: 'AfterLife', kind: 'unreachable', started_at: back(9000), ended_at: back(8960) }] : [] };
}
