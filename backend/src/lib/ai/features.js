/** Every place in CP that pays for AI, by the name the AI spend page shows. A call with a name that isn't here still counts, under "Other". */
const AREAS = [
  { id: 'captain', label: 'Captain Caption', features: { design: 'Checking designs', video: 'Checking videos', brief: 'Checking briefs', site: 'Reading the brand websites', brands: 'Sorting what he knows by brand', learn: 'Learning from old comments' } },
  { id: 'medium', label: 'Medium', features: { brief: 'Writing briefs', score: 'Scoring briefs', headline: 'Reading headlines on ads', market: 'Market Watch', mass: 'Planning a batch of briefs', transfer: 'Moving an idea to another product', account: 'Reading the ad account', signal: 'Reading the buyer e-mail' } },
  { id: 'scripts', label: 'Scripts', features: { import: 'Reading imported scripts', write: 'Writing scripts', chat: 'The script chat', edit: 'Rewriting and checking text', image: 'Storyboard pictures', shoot: 'Shoot plans', voice: 'Voice-over', video: 'Reading reference videos' } },
  { id: 'swipe', label: 'Swipe', features: { brief: 'Reading tickets and dealing cards', picture: 'Making pictures', layout: 'Placing the text', cutout: 'Product cut-outs' } },
  { id: 'studio', label: 'Studio', features: { assistant: 'The Studio assistant', ticket: 'Writing new tickets', brief: 'Creative briefs from a ticket' } },
  { id: 'finance', label: 'Finance', features: { invoice: 'Reading invoices', note: 'Quick notes' } },
  { id: 'creative', label: 'Creative Weekly', features: { summary: 'Writing the weekly summary' } },
  { id: 'production', label: 'Productions', features: { transport: 'Shoot-day transport plan' } },
  { id: 'cp', label: 'CP itself', features: { health: 'Connection check' } },
];
const NAMES = new Map(AREAS.flatMap(a => Object.entries(a.features).map(([k, label]) => [`${a.id}.${k}`, { area: a.id, label }])));

module.exports = { AREAS, NAMES };
