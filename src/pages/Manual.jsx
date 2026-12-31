import { useState, useMemo } from 'react';
import { Search, ChevronDown, ChevronRight, BookOpen, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import clsx from 'clsx';
import { shown } from '../lib/archived';

// ─── Manual Content Data ──────────────────────────────────────────────────────

// ─── Growth team (17 Nov 2026) ─────────────────────────────────────────────────
// RULE (Tomer): every change to the growth team's panel updates this section AND adds a dated line to "What's new".
const GROWTH_WHATS_NEW = [
  { date: '31 Dec 2026', items: [
    '⏱️ How many hours a designer or an editor worked on a task is now for them and for the managers. You still see when it was requested, every status, the review rounds and when it was delivered.',
    '🔮 Medium writes fewer briefs by itself: 8 a week at most (it was about 45), with the story films included. The products that spend the most come first. Briefs you ask for don’t count.',
    '🔮 Medium’s briefs are built on what a winning ad really shows and says: it reads the ad scene by scene, its text and its headline, and the brief says what to keep from it and what is new. Before, it only knew the ad’s name and its numbers.',
    '📅 Dates in the Workload change only when someone in the studio changes them: the planner that used to move tasks by itself now only suggests.',
    '🔗 The studio’s request link is now for people who connect their Monday: press Connect with Monday once and every ticket is really from you. If you’re signed in to CP in the same browser with your Monday connected, you’re in already. There is no list of names to pick from any more.',
    '🤝 Partners outside Particle can still use the request link: they write their full name and work e-mail, and the ticket says NOT VERIFIED at the top so the studio checks with them first.',
    '🕘 When someone edits a script through a share link, CP first saves the script as it was. Open Versions to see it or bring it back.',
    '⏱️ The Studio no longer sends anyone’s clock-in and clock-out times to your browser. Managers see them, nobody else.',
    '🧹 A few things nobody used are hidden for 30 days, with everything in them kept: the old Studio tickets list, script Blocks, Match a video, and Approve / Request changes on script links (comments stay). Miss one? Tell Tomer before 30 January.',
  ] },
  { date: '30 Dec 2026', items: [
    '🔐 Signing in now takes two steps: your password, then a 6-digit code from Google Authenticator on your phone. The first time, CP shows a QR code — scan it with the app, type the code, and save your ten recovery codes (one signs you in if you don’t have your phone). Lost the phone and the codes? Ask Tomer to reset it.',
    '💡 Briefs Creator: writing your own idea works again (it failed every time) — you get your idea in house style and Medium’s sharper version, side by side.',
    '🔑 If you were given a temporary password, choosing your own now works — it was refused before.',
  ] },
  { date: '28 Dec 2026', items: [
    '🔗 The studio’s request link: connect your Monday once (Monday asks you to authorise the studio’s app, in a small window — a ticket you’re writing stays put). Then your tickets and their briefs go to Monday from your own account, Requested by you — not from Tomer’s. (Since 31 Dec everyone at Particle connects; see above.)',
    '🎟️ The request link no longer stops at 20 tickets a day for the whole team: it’s 60 a day per person, and a ticket that failed doesn’t count.',
  ] },
  { date: '23 Dec 2026', items: [
    '⏳ Waiting for your review — at the top of Creative Studio: every ticket you asked for that’s in review right now (Quality Check, Review, For Approval…), who’s on it and how long it has waited — work time, back to zero whenever the status changes, amber after a workday, red after two. In My requests, tickets in review come first, longest wait on top, and the “In review” tile shows the longest wait.',
    '⏱️ Task lists show how long a task has waited: under each status, how long it has been in it now (work time, Sun–Thu 9:00–19:00 — back to zero whenever the status changes, so Fixes Round → For Approval starts again). Over a workday in review it turns amber, over two red. A new “In review” column adds up all the task’s review time and how many times it went to review (video: Review, For Approval, Creative / Marketing Approval · design: Quality Check, For Approval, Creative Approval). “Requested by” is its own column now. Click a column title to sort — longest wait first.',
  ] },
  { date: '16 Dec 2026', items: [
    '📺 TV Library, simpler: click a commercial — its page plays it and lists every file with a labelled button: the TV version for each market (promo code, landing page, Download, Copy link) and its digital versions for Meta & YouTube, by size (9:16, 4:5, 16:9 — Watch, Download, plus the Dropbox folder, Frame.io and Monday ticket). The digital versions come straight from the “Digital Versions” tickets on the Video Projects board; each row shows which sizes a commercial has, and a “Digital versions” filter finds the ones still missing.',
    '🎬 Higgsfield story films say what the product is for: each film now has one moment where the hero uses it the way it’s really used and someone says, in plain words, what it’s for — so a viewer with the sound off knows. Films stay away from grief and loss (no late parent, funeral or illness), and the score marks both down. A film written as one long paragraph now also reads as beats, shots and lines in Medium and on Monday.',
  ] },
  { date: '13 Dec 2026', items: [
    '🎬 Higgsfield story films read like a story now: in Medium and in the Monday update the film opens with the idea in one line, then each beat in order — what we see (the hero shot starred) and what they say — then the end card, the product moment, who and where, look and sound, and the weak spot to watch. The Ads Studio how-to steps come last (folded in Medium). New films are also told to keep to one thread: no side gags, nothing referred to before it’s shown, the brief and the script saying the same thing.',
    '📊 Clearer scores: a brief’s Evidence score now says what it rests on — a named winning ad, the Upspring account read, customers’ own words, brand facts, our past briefs — instead of a flat 70 for every brief. Story films are no longer marked down for what the format itself asks for (60 seconds, no before/after or doctors, the story-film test). The score breakdown shows where the points went and how the brief ranks against the last 30 days — the scorer rarely goes past the high 70s, so a 70 is a good brief. Scores already given stay as they are until a brief is checked again.',
    '🔌 Behind the scenes → Sources tells the truth: the team-briefs card turns amber when it hasn’t been read from Monday for two weeks (it now re-reads by itself every Sunday morning), and new cards show Higgsfield, the Monday send (sent this week, any approved but not sent) and the background worker.',
    '🔎 Find a brief fast: Medium → Briefs now filters by product, type (Something new, New hooks for a winner…), who made it, lane, Captain’s check (on Waiting for you) and when it was made — today, last 7 days, this month or dates you pick — and sorts newest, oldest, readiest or by product. Each list shows how many fit; what’s on shows as chips you can remove one by one, or Clear all.',
  ] },
  { date: '2 Dec 2026', items: [
    '🎯 Your brands first: if you run some of the studio’s brands (say Clearstep, Levitas, Blurr and Biomella), your pages open on them — Creative Studio (Overview, Workload, By product, My requests) and the Campaign Tracker. The switch at the top of each page shows All brands and back.',
    '💬 Comment on your requests: open a ticket you asked for (Creative Studio → My requests) to see its status, updates, links and files — and now write an update, reply or like, right in CP. It posts on Monday as you.',
    '✨ New ticket knows your brands: when what you ask for doesn’t say which brand, it asks among yours (and uses it if you have only one). Levitas is in the brand list too.',
    '🔁 TV Productions for your brands: with Biomella or Blurr, switch brand at the top of the menu to see their TV productions; the Creative Studio works on any brand.',
    '🙅 No BambooHR if you don’t use it: people outside the company sign up with Monday only — no My HR, no clock in / out.',
  ] },
  { date: '30 Nov 2026', items: [
    '⤢ New ticket in full screen: “Full screen” at the top of the form opens every field big — the task name as a title, the brief at full length on the left (it grows as you type, with a word count), brand / delivery / people in cards on the right. “Still needed” at the bottom jumps to each empty field; “Assistant” opens the chat beside it so you can keep asking for changes; drop files anywhere on the screen. Esc closes it.',
    '🧩 New ticket makes several tickets at once: list what you need in one message (or link a doc that lists it) — you get a tab per ticket, each with its own brief and files. Not sure if it’s one ticket or more? It asks, with buttons. You can also split by hand (“Split into tickets”, “+ Add ticket”), change one ticket by naming it (“make the NeoRoot one 15s”), and send them all with “Submit all”.',
    '⏱ My HR, no key needed: CP finds you in BambooHR by your work e-mail; your hours are live in CP and only you see yours. Clock in / out and “Ask for time off” open BambooHR — come back and CP has already updated.',
  ] },
  { date: '25 Nov 2026 — later', items: [
    '⏱ My HR (left menu): connect your own BambooHR once — clock in / out, your hours, time off and balances, who’s out — right in CP, with a 10:00 / 19:00 reminder if you forgot to clock in or out.',
    '⚡ Pages refresh themselves while they’re open, and dark mode looks right now.',
    '🌙 Quiet hours: 🔔 → ⚙️ — no pop-ups at night or all weekend; everything waits in the 🔔.',
  ] },
  { date: '25 Nov 2026', items: [
    '📁 New tickets — from New ticket or from the Briefs Creator — get their folders made for them: video tickets a Dropbox folder and a Frame.io folder, design tickets a Dropbox folder. The links are on the ticket and in the brief. TV tickets get their Frame.io folder in “Productions”, next to the commercial’s other cuts.',
    '🧭 Briefs Creator → Market Watch → new “Built like Particle”: brands with a business like ours in other categories (Upspring Lookalikes — e.g. Harry’s, Intake Breathing) and the ads they keep running for months. Each has “Brief from this”, plus a weekly “Outside idea”.',
    '🧴 The competitor brands in Market Watch now come from Upspring Lookalikes — Particle’s closest rivals, refreshed every Sunday. Brands added by hand stay; removed ones don’t come back.',
    '💬 A task’s updates now look like Monday’s: formatting and tables, pictures and files (click a picture to see it big), likes, who has seen each update, pinned updates first, replies under each update and a search. Status changes show as coloured labels. New tabs: Files (everything on the task) and Activity (status moves, who was put on it, date changes — day by day).',
  ] },
  { date: '24 Nov 2026', items: [
    '📦 New: Creative Studio → By product — every product, week by week: how many video and design tickets are due, how far along they are (Done = ready to go live) and which ones are for Meta. Filter Meta / Not Meta and Video / Design; click a number to see the tickets.',
    '🛠️ Creative Studio → Overview and Workload load again (they showed zeros and “Not part of the Growth Studio”).',
  ] },
  { date: '18 Nov 2026 · evening', items: [
    '🧠 On Air → TV now runs on Particle Brain, copied every hour: spend, orders, MER, AOV and CPO for Day / Week / Month, every spot, station, time of day and market — and the charts go back 13 months, so the same month last year is right there.',
    '⚖️ A week or month still running is compared with the same days of the one before (Mon–Wed vs last Mon–Wed), so the arrows are fair.',
    '🛒 New strip — What TV brought in: site visits from TV, store orders from TV, new customers and how much of the revenue used the TV promo code.',
    '⏳ When the agency hasn’t reported a day yet, the summary says so and shows what the media pre-log has booked.',
  ] },
  { date: '18 Nov 2026 · later', items: [
    '📊 On Air reads the agency’s Excel files too: every spot’s real numbers per day, when and where it first aired, which stations and times of day work best, and what’s booked this week (with the creatives coming up).',
    '🛠️ Gravité shows all its spots again (a reply in the report thread was being read as the day’s report).',
  ] },
  { date: '18 Nov 2026', items: [
    '📅 On Air → Day / Week / Month: every number, chart and spot follows the period — yesterday vs the day before, this week vs last week, this month vs last month.',
    '✍️ On Air opens with a short summary of what happened (spend, orders, MER, the strongest and weakest spot, what’s new), and spots show a plain verdict: Strong, Fine or Weak.',
    '🏷️ Task updates: tagging people works (they get a real Monday mention), and links inside updates (“Uploaded on Dropbox folder”) are blue and clickable.',
  ] },
  { date: '17 Nov 2026 · evening', items: [
    '📡 New: On Air — what’s running on TV right now, from the agency’s daily report: every spot on air with its spend, orders, MER, CPO and AOV, what moved since the last report, what’s new on air, and the agency’s note.',
    '🏷️ Each spot shows our name for it in the CP and its production (PRD number + name) — and what the agency calls it.',
    '🎞️ TV Productions — redesigned: a clean list grouped by stage, a “Coming up” strip (shoots, deliveries, on-air dates, deadlines), filters for product, producer, editor and stage, and the internal editor / designer on every production.',
    '📺 TV Library — the green “On air” dot now follows the agency’s daily report.',
  ] },
  { date: '17 Nov 2026', items: [
    '🎉 Welcome to CP! The growth team has its own panel: Creative Studio, Briefs Creator, New ticket, Campaign Tracker, Ads Library, TV Productions and TV Library.',
    '🔗 Connect your Monday — the briefs and tickets you send from CP land on Monday as you.',
    '📥 Creative Studio → My requests — every ticket you asked for, where it is now.',
    '📊 Creative Studio → Overview — the studio right now: Working, Pending, In review, Fixes, Stuck, by campaign type and by product.',
    '📱 Ads Library — AfterLife’s Fresh to test, live inside CP, plus an “Open AfterLife” button.',
    '📱 Works on your phone — bottom bar with Studio, Briefs, Ticket, Campaigns and More.',
  ] },
];

// The Creative team's manual (25 Nov 2026) — video editors & designers learn CP here. Every change to their pages updates
// this section and adds a dated line to CREATIVE_WHATS_NEW (same rule as the Growth team's).
const CREATIVE_WHATS_NEW = [
  { date: '31 Dec 2026', items: [
    '⏱️ Your hours on tasks are yours: “Time on this task” and the weekly deck show how long you worked, to you and to the managers. You don’t see your colleagues’ hours and they don’t see yours.',
    '🔮 Medium writes fewer briefs by itself: 8 a week at most (it was about 45), with the story films included. The products that spend the most come first. Briefs you ask for don’t count.',
    '🔮 Medium’s briefs are built on what a winning ad really shows and says: it reads the ad scene by scene, its text and its headline, and the brief says what to keep from it and what is new. Before, it only knew the ad’s name and its numbers.',
    '📅 The planner no longer moves your tasks by itself. When you start a task off its planned dates, or a day gets too full, it only suggests new dates, and someone in the studio decides. If a waiting task of yours moves to make room, you get a notification with the old and the new dates.',
    '🕘 When someone edits a script through a share link, CP first saves the script as it was. Open Versions to see it or bring it back.',
    '🔗 Tickets from the studio’s request link now come from people who connected their Monday, so the name on them is real. A ticket from an outside partner says NOT VERIFIED at the top: check with them before you start.',
    '🔒 Your clock-in and clock-out times stay between you and your manager: the Studio no longer sends them to anyone else’s browser.',
    '🧹 A few things nobody used are hidden for 30 days, with everything in them kept: script Blocks, Match a video, and Approve / Request changes on script links (comments stay). Miss one? Tell Tomer before 30 January.',
    '⏱️ A full day is now 8h 36m Sunday to Wednesday and 7h 36m on Thursday: the 42-hour week. My HR and your clock card on Home count your week that way, instead of 45h.',
    '🌴 My Studio still shows who’s away and when, but no longer why. Vacation or sick leave is now between you and your manager.',
    '🧑‍✈️ Captain Caption only comments: he never moves a ticket to another status, on any ticket. The editor, the designer and the requester move it.',
    '🧢 Captain Caption takes a second look at every video, at still frames: words that run together (“myforehead,” — usually the highlighted word growing over the space), captions that cover the product’s label, and product names with a missing capital (“Particle Skin vitamin” → “Particle Skin Vitamin Gummies”).',
  ] },
  { date: '30 Dec 2026', items: [
    '🔐 Signing in now takes two steps: your password, then a 6-digit code from Google Authenticator on your phone. The first time, CP shows a QR code — scan it with the app, type the code, and save your ten recovery codes (one signs you in if you don’t have your phone). Lost the phone and the codes? Ask Tomer to reset it.',
    '💡 Briefs Creator: writing your own idea works again (it failed every time) — you get your idea in house style and Medium’s sharper version, side by side.',
    '🔑 If you were given a temporary password, choosing your own now works — it was refused before.',
    '💾 Scripts: two people can’t write over each other any more. If someone changed the script after you opened it, CP tells you who and when, and you choose: open the newest, or use yours. Both texts are kept in Versions. If a save doesn’t go through, the page says “Not saved” and keeps trying.',
  ] },
  { date: '28 Dec 2026', items: [
    '🃏 Swipe photos in our own look — Particle Life: on Particle tickets, lifestyle photos (people at home, at the mirror, a couple) are now made in a Higgsfield style trained on 18 photos from our hand-made ads, with no product in them; the real bottle (our cut-out) stands beside the words instead, in every layout. Problem shots (the flaw itself) and product shots stay on the usual engine, and problem shots are told to show the flaw plainly. Each draft has a Particle Life switch to make its photo again with it or without it, and the Regenerate box has the same choice. Admins can turn it off for new drafts in Swipe → Backpanel → Pictures.',
  ] },
  { date: '23 Dec 2026', items: [
    '⏳ Waiting for review — a new card on Home (next to Today): the tasks you put in review, how long each has waited (work time, back to zero whenever the status changes; amber after a workday, red after two) and who asked, so you know whom to chase. The same ⏳ time shows on your task cards in My Studio and in the Today list.',
    '⏱️ Task lists show how long a task has waited: under each status, how long it has been in it now (work time, Sun–Thu 9:00–19:00 — back to zero whenever the status changes, so Fixes Round → For Approval starts again). Over a workday in review it turns amber, over two red. A new “In review” column adds up all the task’s review time and how many times it went to review (video: Review, For Approval, Creative / Marketing Approval · design: Quality Check, For Approval, Creative Approval). “Requested by” is its own column now. Click a column title to sort — longest wait first.',
  ] },
  { date: '16 Dec 2026', items: [
    '📺 TV Library, simpler: click a commercial — its page plays it and lists every file with a labelled button: the TV version for each market (promo code, landing page, Download, Copy link) and its digital versions for Meta & YouTube, by size (9:16, 4:5, 16:9 — Watch, Download, plus the Dropbox folder, Frame.io and Monday ticket). The digital versions come straight from the “Digital Versions” tickets on the Video Projects board; each row shows which sizes a commercial has, and a “Digital versions” filter finds the ones still missing.',
    '🎬 Higgsfield story films say what the product is for: each film now has one moment where the hero uses it the way it’s really used and someone says, in plain words, what it’s for — so a viewer with the sound off knows. Films stay away from grief and loss (no late parent, funeral or illness), and the score marks both down. A film written as one long paragraph now also reads as beats, shots and lines in Medium and on Monday.',
  ] },
  { date: '15 Dec 2026', items: [
    '🎞️ A task’s Frame.io versions are in upload order: v1 is the first cut you uploaded and the newest is first and highest, as in Frame.io. A cut that gets comments, or is stacked under a new one, no longer jumps ahead — before, V1 could show as “v2” and as the latest cut in Your delivery and the task picture.',
  ] },
  { date: '14 Dec 2026', items: [
    '👥 The Studio knows who the creative team is: only people with the Creative role in CP (and editors the team setting adds) count as designers and video editors. Someone else put on a ticket — a manager, a requester — keeps their name on the ticket but no longer shows as a designer in Workload, Creative Control or Time tracking, gets no capacity, and is never offered work by Auto-plan, the suggestions or Ask the Studio. Creative Weekly gives person slides to the team only.',
    '✨ “Ask the Studio” steps aside while a task, a list, the ticket form or a confirm is open, so it no longer covers buttons like Archive; it comes back, chat and all, when you close it.',
    '🃏 Swipe drafts read the brief’s V-lines cleanly: labels like “Headline:” or “Top line:” and layout notes stay out of the ad, “V1 Subtitle:” becomes the subtitle, and a “ / ” in a line is where the headline breaks.',
  ] },
  { date: '13 Dec 2026', items: [
    '🎬 Higgsfield story films read like a story now: in Medium and in the Monday update the film opens with the idea in one line, then each beat in order — what we see (the hero shot starred) and what they say — then the end card, the product moment, who and where, look and sound, and the weak spot to watch. The Ads Studio how-to steps come last (folded in Medium). New films are also told to keep to one thread: no side gags, nothing referred to before it’s shown, the brief and the script saying the same thing.',
    '📊 Clearer scores: a brief’s Evidence score now says what it rests on — a named winning ad, the Upspring account read, customers’ own words, brand facts, our past briefs — instead of a flat 70 for every brief. Story films are no longer marked down for what the format itself asks for (60 seconds, no before/after or doctors, the story-film test). The score breakdown shows where the points went and how the brief ranks against the last 30 days — the scorer rarely goes past the high 70s, so a 70 is a good brief. Scores already given stay as they are until a brief is checked again.',
    '🔌 Behind the scenes → Sources tells the truth: the team-briefs card turns amber when it hasn’t been read from Monday for two weeks (it now re-reads by itself every Sunday morning), and new cards show Higgsfield, the Monday send (sent this week, any approved but not sent) and the background worker.',
    '🔎 Find a brief fast: Medium → Briefs now filters by product, type (Something new, New hooks for a winner…), who made it, lane, Captain’s check (on Waiting for you) and when it was made — today, last 7 days, this month or dates you pick — and sorts newest, oldest, readiest or by product. Each list shows how many fit; what’s on shows as chips you can remove one by one, or Clear all.',
    '💲 Captain Caption checks prices: every price in a video or design is compared with Particle’s price sheet at the sale’s % (from the brief — e.g. 25% off, code NEWYEAR25). The crossed-out price must be the full price (or a bundle’s compare-at price); the sale price is the full price minus the %, in cents ($51.75) or whole dollars ($52) — both are fine. A wrong price gets a note on the file and a Monday update tagging you and Aviad. If his note is wrong, reply to it and say why, like any of his notes.',
  ] },
  { date: '2 Dec 2026', items: [
    '🗑 Delete all images: in the Script view, Tools → Delete all images (or “Delete all” on the Visuals column) — tick the scenes’ own pictures, the storyboard frames, or both. Scene pictures are kept in Versions first; deleted storyboard frames are gone (the shots stay, and drawing them again uses Higgsfield credits).',
    '🖼 The storyboard fills the Script view: once the frames are drawn, a scene with no pictures of its own shows its shots’ frames in the Visuals column (each tagged with its shot, e.g. 1A), in the Document layout, on share links and in the PDF. Add your own picture to a scene and it’s used instead; redraw or remove shot frames in Storyboard → Shots.',
    '🎞 Storyboard and Shoot Mode are one tab now: Script · VO · Storyboard. Inside Storyboard, Scenes shows one frame per scene (for clients and Play) and Shots shows every camera shot, with the shot list and On set. A scene without its own frame shows its shots’ frames, so drawing the shots fills the Scenes view too. Share links work the same way.',
    '🧷 References for the frames: in Storyboard → Shots → References (or on the “Draw the storyboard” screen), add product photos, the people (name each photo after the character) and a look picture for mood and colour. They’re saved with the script for the whole team, and every new or redrawn frame follows them.',
    '✏️ Drawn or photo-real: you still choose how the frames look when you draw the storyboard, and now also when you create a script (Storyboard frames: Drawn · Photo-real · Not now).',
    '📄 Document layout: in the Script view, View → Layout → Document shows the script as a page you write top to bottom — scene heading, the picture, the sound under it, a small frame. Same editing, AI on selected words and shortcuts as the table; CP remembers your choice.',
    '📍 Notes on frames everywhere: hover a Storyboard card and click “Note”, or use “Add note” on the picture in Play, then click the spot — the pin opens its thread in Comments. Clients on a comment link can pin notes too (Storyboard, Play and the Shoot board).',
    '🖼 Pictures in PDFs come in: importing a PDF storyboard now brings its pictures as the scenes’ frames, each on the scene from its page (logos and small icons are skipped).',
    '🔔 Tags reach Slack: when someone @mentions you or assigns you a comment, or a client approves or asks for changes, you also get a Slack message from the CP bot (turn it off under Notifications → Slack messages).',
    '🙋 Clients can @mention: on a share link that allows comments, a client can type @ to tag the people already working on that script — its creator and whoever commented or was tagged — and they’re notified.',
    '🎬 Shoot Mode in Scripts: Claude breaks the script into the shots you’ll film — size, angle, camera move, lens, action, VO and timing — and draws a storyboard frame for each (Sketch or Photo-real). New scripts get it by themselves; on older scripts open Shoot Mode and press “Turn on Shoot Mode”.',
    '📋 Shot list for the shoot day: Shoot Mode → Shot list puts the shots in shooting order, grouped by set-up, with cast, props, wardrobe and a time estimate. PDF and CSV buttons for the crew.',
    '✨ Select words in a scene for AI: Shorter, Punchier, 3 options, Fix or Hebrew — click a suggestion to replace them. Tools → Fit to length tightens the VO to your target; Tools → Check the script flags spelling, brand names and risky claims.',
    '🧭 A calmer script toolbar: Script · VO · Storyboard · Shoot Mode, one View menu (row size, columns), one Tools menu, “Listen” for the voiceover and “Present” for full screen. Version history → Compare shows what changed, word by word.',
    '📥 New script, one box: describe it, paste it, drop a file (PDF, Word, TXT, Fountain, Final Draft) or paste a Google Doc / Monday ticket link. No name first — it comes from the file or the brief, the production is guessed, and you fix the scenes in a preview before creating. From a brief, Claude writes three options to pick from; “New version of a script” rewrites one you already have.',
    '💬 Comments: type @ to tag someone (they get a notification), assign a comment to a person with a due date, or “Suggest edit” to propose new wording — the writer sees before/after and accepts or rejects it. The comments inbox has Needs my reply, Assigned to me, All open and Resolved. Pin a comment on a Shoot Mode frame.',
    '🗂 Scripts home: cards with the first frame, status (Draft → Review → Approved → In production), owner, comments, length and Shoot Mode progress, with filters by status, product, production and owner.',
    '📱 On set: Shoot Mode → On set opens the shot list on a phone — tick shots as they’re filmed, see the next shot and time left; ticks also show on the storyboard.',
    '🔗 Share, rebuilt: each link has a role (view, comment, suggest, edit), an expiry, an optional password and the views it shows (script, storyboard, Shoot Mode board and shot list, Play). The dialog shows who opened each link. Clients can Approve or Request changes on the link — approval stamps a version and tells you. Export PDF makes a branded pack: cover, script, storyboard and shot list.',
    '🤝 Approved → Hand off links the production, adds the crew note and links, posts to Monday when you click, and lists the frames to download; then the script moves to In production. Results links the script to its Meta creatives and TV codes and shows spend, ROAS and CPA.',
  ] },
  { date: '1 Dec 2026', items: [
    '🧑‍✈️ On tickets requested by Aviad, Anton or Tom, Captain Caption only leaves notes: he still checks them in Review, Quality Check and For Approval and comments on the video or design, but he doesn’t move the status — you and the requester move it (to Fixes Round, For Approval or Approved). Everyone else’s tickets work as before: he moves them on himself.',
    '💬 Correct him by replying: if one of his notes is wrong, reply to his comment on Frame.io or Figma and say why (“this is right, it’s in the brief”). He drops that note from then on — it won’t come back on the next round, and he learns from it. A reply that only says “fixed / done / תוקן” just means you fixed it.',
  ] },
  { date: '30 Nov 2026', items: [
    '⤢ New ticket in full screen: “Full screen” on the form shows the whole brief big, the details in cards beside it, and a “Still needed” bar that jumps to each empty field. The assistant can sit beside it; Esc closes.',
    '🧩 New ticket makes several tickets at once: list them in one message — a tab per ticket, each with its own brief and files, then “Submit all”. It asks when it isn’t sure, and you can split or add tickets by hand.',
    '⏱ My HR, no key needed: CP finds you in BambooHR by your work e-mail. Your hours are live in CP — the timer, today, this week, the month — and only you see yours.',
    '🟢 Clock in / out: the button (top bar, Home or My HR) opens BambooHR — click Clock In there, come back, and CP has already flipped to your running timer.',
    '🌴 Time off: your balances and requests are here; “Ask for time off” (or a balance card) opens BambooHR’s request form for that kind. Change or cancel requests in BambooHR.',
  ] },
  { date: '29 Nov 2026', items: [
    '👋 Joining CP: your personal invite link opens a page with your e-mail — type your name, choose your own password, and you’re in. The first stop connects your Monday, then your BambooHR (a minute each; “I’m not on BambooHR” if you aren’t) — after that everything you do in CP shows as you.',
    '🖼 Your work, in pictures: every task card, the Today list and the task itself show the latest picture — your newest Figma frame or Frame.io cut while it’s in the works (marked “WIP · Not final”), the Dropbox final once it’s delivered.',
    '🎬 Home → Now: the task you’re on, big — its picture, the deadline, “Open in Figma / Frame.io” and the next step in one click. The line of the day is one small line in it (the full card is still in Arrange).',
    '📝 A task opens with the work first: the picture (click for full size), big Open in Figma / Frame.io / Dropbox buttons, and for video every version (v1, v2, v3…) as thumbnails. The brief comes right after your delivery.',
    '📱 Safe zones: open a vertical creative full size and switch on Reels, Stories or TikTok to see where the app’s buttons and captions will sit — catch text hidden under them before it goes out.',
    '🗂 My Studio board: your work leads — Working, Fixes, Review, then Paused / Stuck, then what’s waiting. Empty columns shrink to a slim strip (you can still drop a card on them).',
    '⏰ Calmer deadlines: red only when you’re a few days late on something that’s yours to do. Long-late shows amber (“Late · since Oct 6”); waiting on someone else (review, paused, stuck) shows grey (“Was due …”).',
    '✅ The delivery checklist ticks itself: when a 9x16, 1x1 (or a “v2”) file lands in the ticket’s Dropbox folder, that box is ticked — with a little folder ✓.',
    '🎞 My reel (left menu): everything you delivered lately, by month, with the finals — filter Video / Design or a product. Home has a My reel card too.',
    '🎨 Brand kit (left menu), rebuilt: every logo, 3D product render, motion template (CTAs, lower thirds, logo animations), background and font straight from the studio’s Dropbox — with real previews. One search for everything (press /), tabs, filters by product and file type, and “Ready to use” vs “Everything” (adds the After Effects / Cinema 4D working files).',
    '⬇️ Brand kit downloads: the download button on any card, or tick several (Shift-click for a range, or “Select folder”) and get them as one .zip. Click a card to see it full size — videos play, fonts show in themselves, logos on any background — and ← → through the rest.',
    '📘 Brand kit → Guidelines: the brand book made usable — every colour’s HEX, RGB, CMYK and Pantone (click to copy), the typefaces, the logo rules (clear space, minimum size, variations), the taglines and the brand book’s pages.',
    '▶ On Air: rest on a video and it plays in place; click for full size. On “Mine”, your own creatives show their thumb-stop, hold and CTR (last 28 days) — never money.',
    '📺 TV Library: rest on a commercial’s picture and it plays; click to watch it full size.',
    '📊 Team Weekly: each week has a cover made of what the team shipped, past weeks sit in a grid, and “Jump to my slide” opens the deck on your work.',
    '📱 On a phone, Clock in sits at the top. The $ / ₪ switch is gone — your CP never shows money.',
  ] },
  { date: '25 Nov 2026 — later', items: [
    '🔑 Studio passwords (left menu): every studio login from the Access Passwords board — search, copy the login, reveal or copy the password (it hides again after 20 seconds), edit, or add a new one. It’s the Monday board itself, live.',
    '🎡 Home → My week: a wheel of your week’s tasks — by status, priority, requester, campaign type, product or type. Arrows go a week back or forward; click a slice to see its tasks. Still-open tasks from earlier weeks count as “carried over”.',
    '🎬 Home → Line of the day — the studio’s movie line, on your Home too.',
    '⚡ Live: Home and My Studio refresh themselves every 30 seconds (“● Live” at the top). A task you were just put on, or one someone else moved, shows a green New / Moved badge and a note at the top. An open task’s updates refresh every 20 seconds.',
    '🌙 Dark mode looks right now — every page.',
    '⏱ My HR (left menu): connect your own BambooHR once, then clock in / out, see today’s and this week’s hours, ask for time off, see your balances and who’s out — all in CP. A reminder at 10:00 if you haven’t clocked in, and at 19:00 if you’re still clocked in. The pill next to the 🔔 shows if you’re in.',
    '⏳ A task now shows “Time on this task”: when it was asked for, how long you actually worked on it (Working while you were clocked in), review rounds and where it waited.',
    '🎬 Cards show the latest Frame.io version in the task’s folder and its comment count (e.g. “v3 · 💬 4”); the task panel shows the file name too.',
    '✅ Delivery checklist: the task’s “Sizes needed” (× versions) as boxes in the task panel — tick each as you finish; the card shows 2/6. All ticked → CP asks if it should go to Review.',
    '▶ Now working on: the task you have in Working sits next to the clock at the top, with a running timer (it pauses while you’re clocked out). Click it to open the task.',
    '📅 My Studio → Week: ◀ ▶ go back and forward, and finished tasks show (green ✓) — “Show finished” turns them off.',
    '🏆 Home → My month: delivered, worked per task, review rounds, on time and your ads live on Meta — and months back.',
    '🌙 Quiet hours: 🔔 → ⚙️ → no pop-ups at night or all weekend — they wait in the 🔔.',
    '⏱ My HR opens with “Let’s connect your BambooHR” — two steps and you’re in.',
    '🧩 Home is yours to arrange: drag any card anywhere (⠿), resize it (⅓ ½ ⅔ Full, or drag its corner), hide it — and a tidier default (Today next to My clock, My week next to My month).',
    '⏰ Home → My clock: Clock in / Clock out in one click, today’s time, and your month so far against what’s expected (with % and how much is left to the month’s target).',
    '🌴 My Studio shows who on the team is out — vacation, sick or other — today and coming up, and the Week view marks each day with who’s out (and holidays).',
    '🗂️ My Studio, Monday-style: Filter by any field (status, priority, deadline, product, type, campaign, who asked, brand, board, missing link, checklist — with counts), Quick filters (Overdue, Due this week, Needs my link, High priority, In review, Fixes), Sort, Group by any field (board and table), table Columns (show, hide, order), change a status right in the table, and saved Views as tabs.',
  ] },
  { date: '25 Nov 2026', items: [
    '🎬 A video ticket made in CP (New ticket or Briefs Creator) already has its Frame.io folder — Video › year › month › product › the ticket (TV: Productions › product › the commercial). Upload your cuts there; the link is on the task.',
    '🎉 Your own CP: Home, My Studio (Board · My tasks · Week), New ticket, Briefs Creator, Productions, TV + Ads Library, On Air, My AfterLife and the Team Weekly — no need to open Monday for your day-to-day.',
    '🔗 Paste your Frame.io (video) or Figma (design) link right on the task — “Your delivery” at the top, or “+ Frame.io link” on the card. Once it’s saved CP asks if it should go to Review.',
    '🔔 Notifications: when your task’s status moves, someone writes or tags you, you’re put on a task, or your ad goes live on Meta. Choose what you get in 🔔 → ⚙️.',
    '📄 Briefs read cleanly: the facts on top, labelled sections, Dropbox / Frame.io / Figma links as named chips.',
  ] },
];

const CREATIVE_CATEGORY = {
  id: 'creative', label: 'Creative team', color: 'from-violet-500 to-[#0808f8]', creativeOnly: true,
  sections: [
    {
      id: 'creative-whats-new', icon: '✨', label: 'What’s new',
      summary: `Latest: ${CREATIVE_WHATS_NEW[0].date} — what changed in your CP, newest first.`,
      keywords: ['new', 'updated', 'changes', 'release'],
      content: CREATIVE_WHATS_NEW.map(w => ({ type: 'guide', title: w.date, steps: w.items })),
    },
    {
      id: 'creative-start', icon: '🚀', label: 'Start here',
      summary: 'Connect your Monday once — then everything you do in CP lands on Monday as you.',
      keywords: ['start', 'monday', 'connect', 'login', 'welcome'],
      content: [
        { type: 'guide', title: 'First time', steps: [
          'Sign in with the email the studio gave you.',
          'Click “Connect your Monday” (top right of every page, or More → My Monday). Your status changes, updates and links then show as you on Monday — your name, your notifications.',
          'Open Home — your day — and My Studio — your board.',
        ]},
        { type: 'tips', items: [
          'Not connected yet? CP still works — it signs what you write with your name.',
          'You see your own tasks only. The studio sets timelines, people and deadlines; you move the status, write, and add your links.',
        ]},
      ],
    },
    {
      id: 'creative-home', icon: '🏠', label: 'Home',
      summary: 'Your day: what’s late and due, what needs your link, what changed for you, your ads on air.',
      keywords: ['home', 'dashboard', 'today', 'arrange', 'widgets'],
      content: [
        { type: 'guide', title: 'The cards', steps: [
          'Now — the task you’re on (Working first, then Fixes, then the most urgent): its latest picture (click for full size), the deadline, Open in Figma / Frame.io and “Move to …”. The line of the day sits at its bottom.',
          'Today — overdue, due today, next two days, and your next tasks in the smart order, each with its picture. “→ Review” moves one on.',
          'My reel — the last six things you delivered; click for the whole reel.',
          'Waiting for your link — tasks you’re working on with no Frame.io / Figma link yet.',
          'For you — your latest notifications. Coming up — your next deadlines.',
          'Your ads on air — your creatives running on Meta (from AfterLife). Team Weekly and My AfterLife — one click away.',
          'Line of the day — the studio’s movie line as a big card: hidden by default (it’s one line in Now); bring it back in Arrange.',
          'My week — a wheel of your week: switch Status · Priority · Requester · Campaign type · Product · Type; ◀ ▶ move a week; click a slice (or its row) to list those tasks and open one. “Carried over” = still open from an earlier week.',
          'My month — delivered, worked per task (Working while clocked in), review rounds, on time and your ads live on Meta; ◀ ▶ for earlier months.',
        ]},
        { type: 'tips', items: [
          'The page is live — it refreshes every 30 seconds while it’s open (“● Live · updated 12s ago”). New tasks and moves by others get a green badge for two minutes.',
        ]},
        { type: 'guide', title: 'Make it yours', steps: [
          'Move a card anywhere: hover it and drag the ⠿ grip (top-right of the card) to where you want it — the others make room. Cards pack together with no gaps.',
          'Resize: pick ⅓ · ½ · ⅔ · Full in the card’s top-right, or drag its bottom-right corner sideways.',
          'Hide a card with the crossed eye; Arrange shows the hidden ones (click to bring back) and “Back to the default”. It’s all saved for you, on any computer.',
        ] },
      ],
    },
    {
      id: 'creative-studio', icon: '🗂️', label: 'My Studio — Board, My tasks, Week',
      summary: 'Every task you’re on: a Kanban board like Monday’s (smarter), a table, and your two weeks.',
      keywords: ['board', 'kanban', 'tasks', 'status', 'week', 'workload', 'drag', 'deadline', 'priority'],
      content: [
        { type: 'guide', title: 'Board', steps: [
          'Columns are your statuses, your work first: Working, Fixes, Review, then Paused / Stuck, then what’s waiting to start. An empty column is a slim strip — still a place to drop a card. Drag a card to another column — the status changes on Monday as you.',
          'Each card shows the task’s latest picture: the newest Figma frame / Frame.io cut while it’s in the works (“WIP · Not final”), the Dropbox final once delivered. Compact cards show it small.',
          'Cards are sorted for you: late and due-today first, then priority (Critical, High), then what starts and is due first.',
          '“By deadline” regroups the same tasks: Overdue · Today · Next 2 days · This week · Later · No deadline.',
          'A card shows the product, the deadline, the timeline, Frame.io / Dropbox / Figma buttons and who asked. “+ Frame.io link” / “+ Figma link” when a task you’re working on doesn’t have one yet.',
          'Deadline colours: red = a few days late on something that’s yours to do · amber = due soon, or late for a long time (“Late · since …”) · grey = waiting on someone else (“Was due …”).',
        ]},
        { type: 'guide', title: 'Filter, sort, group, views (like Monday)', steps: [
          'Filter — every field with how many tasks each choice has: status, priority, deadline, product, type, campaign, who asked, brand, board, missing Frame.io / Figma link, checklist. Pick any mix; the chips underneath show what’s on (✕ removes one).',
          'Quick filters — one click: Overdue · Due this week · Needs my link · High priority · In review · Fixes.',
          'Sort — Smart (what’s next), deadline, priority, status, timeline start, created, name, product; ascending or descending.',
          'Group — the Board and the table can group by status, deadline, priority, product, type, campaign, who asked, brand or board. (Drag-to-move works when grouped by status.)',
          'Views — set it up the way you like, then “Save as view”: it becomes a tab next to Main (✕ deletes it). Everything is saved for you, on any computer.',
        ]},
        { type: 'guide', title: 'My tasks and Week', steps: [
          'My tasks — a Monday-style table: Group by any field (or none), Columns to show / hide / reorder, click a column title to sort, click a status to change it right there. Each group shows its status mix as a bar; Collapse all / Expand all.',
          'Week — two working weeks with each task’s timeline as a bar and the deadline as ◆; ◀ ▶ go back and forward (finished tasks show with a green ✓ — “Show finished” hides them), and what isn’t scheduled yet below.',
        ]},
        { type: 'tips', items: ['Arrange — choose what a card shows, compact cards, show Done. Search finds a task by name, product or who asked.'] },
      ],
    },
    {
      id: 'creative-task', icon: '📝', label: 'A task — status, links, brief, updates',
      summary: 'Open any task: move it on, paste your link, read the brief, talk.',
      keywords: ['task', 'brief', 'frame', 'figma', 'dropbox', 'link', 'review', 'update', 'reply', 'like', 'files'],
      content: [
        { type: 'guide', title: 'The work first', steps: [
          'At the top: the task’s latest picture — click it for full size. A vertical creative gets “Safe zones”: Reels, Stories or TikTok show where the app’s buttons and captions sit.',
          'Big buttons open it in Figma / Frame.io / Dropbox. For video, every version (v1, v2, v3…) is a row of thumbnails — click one to watch it.',
        ] },
        { type: 'guide', title: 'Status', steps: ['Its status, “Move to …” for the next step in one click, and “Other status” for the rest.'] },
        { type: 'guide', title: 'Your delivery — Frame.io / Figma', steps: [
          'Video: paste the Frame.io review link. Design: paste the Figma link. The Dropbox folder is made with the ticket — open or copy it right there.',
          'A video ticket made in CP comes with its Frame.io folder already (Video › year › month › product › the ticket; TV: Productions › product › the commercial). Upload there — or replace it with your review link.',
          '“Paste” reads what you copied and saves it straight away (only the right kind of link is accepted).',
          'Then CP asks: “Ready to send it to Review?” — one click and it moves.',
          'Copy and Replace are next to a saved link.',
          'Under it: the latest file in the Frame.io folder (version, when, how many comments), and the delivery checklist from “Sizes needed” (× versions) — tick each one; everyone on the task sees the same ticks. All done → “Ready to send it to Review?”.',
          'The checklist ticks itself when the file is already in the ticket’s Dropbox folder — a file named with its size (9x16, 1x1, 4x5…) and, for versions, “v2” — shown with a little folder ✓.',
        ]},
        { type: 'guide', title: 'Brief and updates', steps: [
          'The brief comes right after your delivery: the facts in boxes, then labelled parts (task, concept, reference, hooks, script). The task’s details and time follow it.',
          'Write an update with @ to tag someone, attach files (drop or paste a screenshot), reply under any update, like.',
          'Files — everything on the task. Activity — every status move and date change, day by day.',
        ]},
      ],
    },
    {
      id: 'creative-notify', icon: '🔔', label: 'Notifications',
      summary: 'Status moves, updates, tags, new tasks, and your ad going live — choose what you get.',
      keywords: ['notifications', 'bell', 'alerts', 'desktop', 'settings', 'meta', 'live'],
      content: [
        { type: 'guide', title: 'What you hear about', steps: [
          'Your task’s status moved (by someone else) · someone wrote or replied on your task · someone tagged you · you were put on a task.',
          'Your ad was uploaded to Meta, and when it starts running (from AfterLife — usually the next day).',
        ]},
        { type: 'guide', title: 'Settings', steps: ['🔔 → ⚙️: switch each kind on or off, the corner pop-up, and desktop notifications (your browser asks once).', 'Quiet hours: pick the hours (e.g. 20:00–08:00) and/or all Fri–Sat — nothing pops up then; it all waits in the 🔔.'] },
      ],
    },
    {
      id: 'creative-more', icon: '🧭', label: 'Briefs, tickets, productions, On Air, reel, brand kit, Weekly',
      summary: 'Everything else in your CP — all without money.',
      keywords: ['medium', 'brief', 'ticket', 'productions', 'library', 'on air', 'afterlife', 'weekly', 'reel', 'portfolio', 'brand kit', 'logo', 'font', 'colour', 'color', 'packshot', 'copy rules', 'safe zone', '3d', 'render', 'cta', 'lower third', 'zip', 'download', 'pantone', 'cmyk', 'brand book'],
      content: [
        { type: 'guide', title: 'Pages', steps: [
          'New ticket — ask for work; it’s created on Monday as you. Several at once: list them in one message — a tab per ticket, then “Submit all”.',
          'Briefs Creator (Medium) — write briefs in the team’s style; you see your own.',
          'Productions — what’s being made and when (shoots, deliveries, on-air). TV Library and Ads Library — past work and fresh ads.',
          'On Air — what runs on Meta (live since, ended on, yours first) and on TV (spots, first airing, what’s booked). Rest on a video to play it; click for full size (with safe zones). On “Mine” your own creatives show thumb-stop, hold and CTR for the last 28 days. No money.',
          'TV Library — click a commercial: watch it, then download the TV version for a market or a digital version by size (9:16, 4:5, 16:9). Rest on a commercial’s picture to preview it.',
          'My reel — everything you delivered lately, by month, with the finals; filter Video / Design or a product.',
          'Brand kit — every logo, 3D render, motion template, background and font from the studio’s Dropbox, with previews. Search (press /), pick a tab, filter by product or file type; click a card to see it full size, tick several for one .zip. Guidelines has the colour codes (HEX / RGB / CMYK / Pantone — click to copy), the typefaces, the logo rules and the brand book’s pages; Copy rules has what Captain Caption checks. The studio adds the Dropbox folders (Manage the kit) and the kit re-reads them every day.',
          'My AfterLife — your own AfterLife page; “Open in a new tab” for the full screen.',
          'Team Weekly — the team’s Sunday deck, to watch: each week has a cover of what the team shipped, past weeks sit in a grid, and “Jump to my slide” / “My slide” opens it on your work.',
        ]},
      ],
    },
    {
      id: 'creative-hr', icon: '⏱', label: 'My HR — clock in, time off',
      summary: 'Your hours live from BambooHR, time off, who’s out — clocking and requests open BambooHR.',
      keywords: ['hr', 'bamboo', 'bamboohr', 'clock', 'clock in', 'clock out', 'hours', 'vacation', 'time off', 'sick', 'holiday'],
      content: [
        { type: 'guide', title: 'Nothing to connect', steps: [
          'CP finds you in BambooHR by your work e-mail — no API key. Not found? You’ll see “You’re not in BambooHR yet”; once HR adds you with that e-mail, it fills in by itself.',
          'Only you see your hours and requests (and HR / Tomer).',
        ]},
        { type: 'guide', title: 'Every day', steps: [
          'Clock in / Clock out — the button on My HR, Home, or the pill next to the 🔔 opens BambooHR. Click Clock In / Clock Out there and come back: CP shows “Waiting for BambooHR…” and flips to your running timer within seconds.',
          'Today and this week: your hours against a full day (8h 36m Sun–Wed, 7h 36m Thu), live.',
          'Time off: your balances and requests. “Ask for time off” — or click a balance — opens BambooHR’s request form (that kind already picked). Change or cancel a request in BambooHR.',
          'Who’s out this week / next week, and your details from BambooHR.',
          'Home → My clock: the timer, plus your month so far (hours vs. expected, %, what’s left to the month’s target).',
        ]},
        { type: 'tips', items: [
          'At 10:00 CP reminds you if you haven’t clocked in; at 19:00 if you’re still clocked in (not on Fri / Sat, holidays or your days off). Turn it off in 🔔 → ⚙️.',
          'Forgot to clock out yesterday? My HR says so — “Fix it in BambooHR” opens your timesheet.',
        ]},
      ],
    },
    {
      id: 'creative-passwords', icon: '🔑', label: 'Studio passwords',
      summary: 'Every studio login — the Access Passwords board on Monday, live.',
      keywords: ['password', 'passwords', 'login', 'logins', 'access', 'account', 'artlist', 'credentials'],
      content: [
        { type: 'guide', title: 'Find and use a login', steps: [
          'Left menu → Studio passwords. Particle / Blurr at the top; search, or pick a section (Creative Studio, Footage, AI Assets, Media, Production).',
          'Copy next to the login copies it. The 👁 shows the password for 20 seconds; Copy next to it copies it without showing it.',
          'The link under the name opens the service.',
        ]},
        { type: 'guide', title: 'Change or add one', steps: [
          'Hover a card → ✏️ to change the login, password, link or renewal day (leave the password empty to keep it).',
          '“+ Add login” adds a new one in the section you pick. It’s saved straight to the Monday board.',
        ]},
        { type: 'tips', items: [
          'Every reveal, copy and change is logged (who and when — never the password itself).',
          'Please don’t paste passwords into Monday updates, chats or briefs — keep them here.',
        ]},
      ],
    },
  ],
};

const GROWTH_CATEGORY = {
  id: 'growth',
  label: 'Growth team',
  color: 'from-teal-400 to-blue-600',
  growthOnly: true,
  sections: [
    {
      id: 'growth-whats-new', icon: '✨', label: 'What’s new / updated',
      summary: `Latest: ${GROWTH_WHATS_NEW[0].date} — what changed in your panel, newest first.`,
      keywords: ['new', 'updated', 'changes', 'release', 'whats new', 'growth'],
      content: GROWTH_WHATS_NEW.map(w => ({ type: 'guide', title: w.date, steps: w.items })),
    },
    {
      id: 'growth-start', icon: '🚀', label: 'Start here',
      summary: 'What you have in CP, and the first thing to do.',
      keywords: ['growth', 'start', 'welcome', 'menu', 'panel', 'access'],
      content: [
        { type: 'guide', title: 'Your menu (left panel — on your phone, the bottom bar + More)', steps: [
          'Creative Studio — the studio right now, the workload, tickets by product week by week, and your own requests.',
          'Briefs Creator — Medium, the AI creative strategist: write briefs, approve them, send them to Monday.',
          'New ticket — ask the studio for Video or Design work in plain words.',
          'Campaign Tracker — every campaign, grouped by type, with its tickets.',
          'On Air — what’s running on TV right now.',
          'Ads Library — AfterLife’s Fresh to test: finished creative that never ran on Meta.',
          'TV Productions — what’s being made, who’s editing it and what’s coming (no budgets).',
          'TV Library — every TV commercial: click one to watch it and get its TV and digital versions.',
        ]},
        { type: 'guide', title: 'First thing: connect your Monday', steps: [
          'The first time you sign in, CP asks you to connect your Monday — click “Connect Monday” (or paste your personal token: Monday → your picture → Developers → My access tokens).',
          'After that, every brief and ticket you send is created on Monday as you — your name, your notifications.',
          'Skipped it? Click “Connect Monday” at the top of any page (or More → My Monday on your phone).',
        ]},
        { type: 'guide', title: 'Growth managers: your brands', steps: [
          'If you run some of the studio’s brands, an admin sets them on your user — your pages then open on those brands (the coloured dots at the top).',
          'The switch at the top of every page: your brands · All brands. CP remembers your choice.',
          'My requests shows your tickets for your brands; “N more for other brands” switches to all of them.',
          'Open any ticket you asked for to read its updates, links and files and to comment — it posts on Monday as you. Other tickets are view-only.',
        ]},
        { type: 'tips', items: [
          'You see timelines and stages, never budgets or payments.',
          'The workload is view-only: the studio schedules and moves the work. Click any task to see it — and comment on the ones you asked for.',
        ]},
      ],
    },
    {
      id: 'growth-studio', icon: '🎬', label: 'Creative Studio',
      summary: 'Overview, Workload, By product and My requests.',
      keywords: ['studio', 'overview', 'workload', 'requests', 'my requests', 'tickets', 'status', 'product', 'by product', 'meta', 'week'],
      content: [
        { type: 'guide', title: 'Overview', steps: [
          'The studio right now: how many tasks are Working, Pending, In review, Fixes and Stuck — video and design.',
          'By campaign type and by product: where the studio’s time is going.',
          'Your briefs from the Briefs Creator, with their status.',
        ]},
        { type: 'guide', title: 'Workload', steps: [
          'Who’s on what, day by day — designers and video editors, 1, 2 or 4 weeks.',
          'Click a bar to open the task: status, dates, files, the brief and the updates.',
          'View only — nothing here moves or reschedules work.',
        ]},
        { type: 'guide', title: 'By product', steps: [
          'Every product down the side, four weeks across (‹ › to move a week). Each ticket sits in the week it’s due: the end of its timeline on Monday, else its deadline.',
          'In each week: how many video and design tickets, and a bar of how far along they are — green is Done (ready to go live), purple In review, orange Fixes, blue Working, grey Queued, red Stuck.',
          '“Meta” shows only tickets whose Platform on Monday is Meta; “Not Meta” the rest (Google, TikTok, TV, website… and tickets with no Platform).',
          'Overdue = open tickets due before these weeks. No date = open tickets with no timeline or deadline yet.',
          'Click a number to list those tickets; click a ticket for its brief, files and updates.',
        ]},
        { type: 'guide', title: 'My requests', steps: [
          'Every Video and Design ticket where you are “Requested by” on Monday — open ones first, finished ones from the last 60 days.',
          'Filter Open / Finished, Video / Design, or search. “Late” means past its deadline.',
          'It follows your Monday user — connect your Monday so it’s exactly you.',
        ]},
      ],
    },
    {
      id: 'growth-briefs', icon: '🔮', label: 'Briefs Creator (Medium)',
      summary: 'Write, approve and send briefs — in the team’s style, with your name on them.',
      keywords: ['medium', 'brief', 'briefs', 'approve', 'submit', 'monday', 'hook', 'script', 'holiday', 'higgsfield'],
      content: [
        { type: 'guide', title: 'Write a brief', steps: [
          'Today → “What do you want to make?”, or Create: I have an idea · Build on a winner · Headline → video hook · Plan a holiday · Higgsfield story film.',
          'Medium writes it in the team’s house style from what won; Captain Caption proofreads every on-screen line.',
          'Open the brief to read it, edit it, change its campaign, or ask Medium to improve it.',
        ]},
        { type: 'guide', title: 'Approve and send', steps: [
          'Approve → it becomes a Monday ticket with the brief as its update, in the right campaign.',
          'The brief says “Brief by Medium for you · approved by you”. With your Monday connected, Monday shows you as its creator.',
          'Briefs tab: your briefs only. Medium never writes briefs for you on its own.',
          'Looking for one? Filter the Briefs tab by product, type, lane or when it was made, or search its hook — the chips under the filters show what’s on.',
        ]},
        { type: 'tips', items: [
          'Market Watch and Behind the scenes are there to read — what Medium believes, its tests and its sources.',
          'Market Watch → “Built like Particle” shows brands with a business like ours in other categories (Upspring Lookalikes). Their long-running ads are formats to borrow — “Brief from this” opens Create with the ad attached.',
          'If Captain Caption flags a must-fix, fix the line (or ask an admin to override).',
        ]},
      ],
    },
    {
      id: 'growth-ticket', icon: '✨', label: 'New ticket',
      summary: 'Ask the studio for work in plain words.',
      keywords: ['ticket', 'new ticket', 'request', 'design', 'video', 'monday'],
      content: [
        { type: 'guide', title: 'How', steps: [
          'Write what you need like you’d tell the team — paste links, add files or screenshots.',
          'The assistant picks Video or Design, fills the Monday form and asks only what’s missing.',
          'Submit → the ticket is on Monday (as you, when your Monday is connected), with a Dropbox folder for the finished files — and for video a Frame.io folder for the cuts. Both links are on the ticket and in the brief.',
        ]},
        { type: 'guide', title: 'Full screen', steps: [
          '“Full screen” (top right of the form) opens the ticket over the whole screen: the task name big as a title, the brief fields at full length (they grow as you type), and the details in cards — Brand & product, Delivery, People, Files.',
          'The bar at the top: Video / Design, how many required fields are filled, and — with several tickets — a tab per ticket. The bar at the bottom: “Still needed” — click a field to jump to it — and Submit.',
          '“Assistant” opens the chat beside the form (it remembers your choice), so you can keep asking for changes while you read. Drop files anywhere on the screen. Esc or “Exit full screen” goes back.',
        ]},
        { type: 'guide', title: 'Several tickets at once', steps: [
          'List them in one message (“1. … 2. … 3. …”, or “a Gravité static, a NeoRoot UGC edit and a BF banner”) — or link a doc that lists them. Each gets its own tab and its own brief, written side by side.',
          'Versions, sizes, hooks and cutdowns of the same piece stay in one ticket. When it can’t tell (“3 statics”), it asks — click “3 separate tickets” or “One ticket, 3 versions”.',
          'Change one ticket by naming it (“the NeoRoot one is due Sunday”) or all of them (“Natalie on all”). Tabs show what’s ready (green) and how many fields are missing (yellow).',
          'By hand: “Split into tickets”, “+ Add ticket” (keeps the brand, product, deadline and requester), duplicate or remove a tab. Files: click a file under the form to leave it off that ticket.',
          '“Submit all” creates them one after another and lists every ticket with its Monday link; “Submit this one” sends just the open tab.',
        ]},
      ],
    },
    {
      id: 'growth-campaigns', icon: '📣', label: 'Campaign Tracker',
      summary: 'Every campaign, grouped by type, with its tickets.',
      keywords: ['campaign', 'campaigns', 'group', 'higgsfield', 'holiday', 'launch', 'concept'],
      content: [
        { type: 'guide', title: 'Reading it', steps: [
          'Groups: Higgsfield Cinematic, Images into Videos, Holidays & Sales, Launches & Retail, Faces & Partners, Tests & Other Brands, Concept Families, Evergreen.',
          'Open a campaign to see its tickets, who’s on them and their dates; click a ticket for the details.',
          'Filter by Active / All / Finished, Video / Design, product, or who requested it.',
        ]},
      ],
    },
    {
      id: 'growth-onair', icon: '📡', label: 'On Air',
      summary: 'What’s running on TV right now — the numbers from Particle Brain (hourly), the notes and plan from the agency.',
      keywords: ['on air', 'onair', 'tv', 'live', 'spots', 'agency', 'report', 'mer', 'aov', 'cpo', 'networks', 'prd', 'production', 'brain', 'particle brain', 'sessions', 'new customers', 'promo code', 'markets'],
      content: [
        { type: 'guide', title: 'TV', steps: [
          'Pick Day, Week or Month at the top — everything follows it: yesterday vs the day before, this week vs last week, this month vs last month.',
          'The blue card says what happened in one breath: spend, orders, MER, the strongest and weakest spot, what’s new on air.',
          'Every product on TV (Face Cream, Gravité…): spend, orders, MER, AOV and CPO against the period before, and a chart per day, week or month (Spend / Orders / MER). The month chart shows the last 13 months, so you can compare with the same month last year.',
          'A week or month that’s still running is compared with the same days of the one before — this Mon–Wed vs last Mon–Wed, 1–18 Nov vs 1–18 Oct. The small line under each number also shows the whole previous period.',
          'What TV brought in: site visits from TV, store orders and revenue from TV, new customers (and their share), and how much of the TV revenue used the TV promo code.',
          'On air now (Month: everything that aired this month): each spot’s poster with a verdict — Strong / Fine / Weak against the product’s MER — its share of spend, orders, CPO, and how it moved (since the last report · vs last week · vs last month). NEW = first seen on air recently. Sort by Spend, MER or New.',
          'Each spot carries our name for it in the CP, its production (PRD number + name — click it to open TV Productions) and, underneath, what the agency calls it, its code and when it first aired (date · time · station).',
          'Booked this week: the agency’s plan — what’s booked, in which markets, and which creatives rotate (“Coming up” = booked but not aired yet).',
          'Where it works / When it works / Markets: the stations, times of day and markets for the period, green above the product’s MER and red below.',
          'Play opens the commercial’s file from the TV Library; “Not in the TV Library” means no commercial there has that code yet.',
          'From us to the networks: every new creative the team emailed the agency — Sent → Agency confirmed → On air — with the networks it was sent to.',
          'What the agency says: the daily notes and replies, newest first.',
        ]},
        { type: 'tips', items: [
          'The numbers come from Particle Brain, copied every hour (Brain gets them from the agency’s system). The agency’s email is read every day at 17:00 for its note, the booked plan and the creatives we sent.',
          'If the agency hasn’t reported a day yet, the summary says so and shows what the media pre-log has booked for it.',
        ]},
      ],
    },
    {
      id: 'growth-ads', icon: '📱', label: 'Ads Library',
      summary: 'AfterLife’s Fresh to test, live in CP.',
      keywords: ['ads', 'library', 'afterlife', 'fresh to test', 'download', 'never ran'],
      content: [
        { type: 'guide', title: 'Using it', steps: [
          'Fresh to test = finished creative that never ran on Meta — filter by page, product, size and format, open a quick view, download.',
          '“Open AfterLife” opens it full screen in its own tab.',
          'Downloads are logged in AfterLife under your name.',
        ]},
        { type: 'tips', items: ['If it says “This link expired”, click Reload — it opens a fresh session.'] },
      ],
    },
    {
      id: 'growth-productions', icon: '🎞️', label: 'TV Productions & TV Library',
      summary: 'What’s being made and when · every commercial’s final files.',
      keywords: ['productions', 'tv', 'timeline', 'shoot', 'delivery', 'on air', 'library', 'commercials', 'masters'],
      content: [
        { type: 'guide', title: 'TV Productions', steps: [
          'At the top: In the works, Shooting soon, Delivering and Going on air (next 30 days) — click one to see only those.',
          'Coming up: the next shoots, deliveries, on-air dates, deadlines and schedule steps, in order — click one to jump to its production.',
          'The list is grouped by stage. Each production shows its product, producer, the internal editor / designer (from its Studio tickets), what’s next and where it is (Pre → Shoot → Post → Delivery → On air).',
          'Click a production for its dates, schedule, team and Studio tickets (open any ticket in Monday).',
          'Filter by product, producer, editor / designer or stage, or search. No budgets or payments are shown to the growth team.',
        ]},
        { type: 'guide', title: 'TV Library', steps: [
          'Every TV commercial — pick a product (or search a name, promo code or landing page); Show / Market / Length / Digital versions narrow it further.',
          'Click a commercial to open its page: watch it, then TV versions (one per market — promo code, landing page, Download, Copy link) and digital versions for Meta & YouTube by size (Watch, Download, and the Dropbox folder, Frame.io and Monday ticket).',
          'Digital versions come from the “Digital Versions” tickets on the Video Projects board (their Dropbox column), checked every hour. A row’s “Digital” label lists the sizes it has; “No digital yet” means no ticket is linked to it.',
          'The green “On air” dot follows the agency’s daily report (On Air → TV).',
        ]},
      ],
    },
  ],
};

// ─── Brand partners (2 Dec 2026) ─────────────────────────────────────────────────
// Other brands ordering work from the Particle studio (Clearstep, Levitas, Blurr, Biomella). Every change to their
// pages updates this section and adds a dated line here.
const BRAND_WHATS_NEW = [
  { date: '2 Dec 2026', items: [
    '👋 Welcome to Particle Studio’s CP — one place to ask the studio for work and follow it: Home, Requests, New ticket and the Ads Library.',
    '📊 Home: where every ticket for your brands is — Pending, Working, In review, Fixes, Stuck, Late, Delivered. Pick a brand at the top; click a number to see those tickets.',
    '👥 You and your teammates share everything: every ticket for your brands shows, whoever asked — “Mine” shows only yours.',
    '💬 Open any ticket to read its updates, links and files and to write to the studio — it posts on Monday as you.',
    '🔔 The bell tells you when a ticket for your brands is ready for review, back in fixes, stuck or delivered, and when someone writes on it.',
    '📄 New ticket reads Google Docs: paste the link and the brief takes what the doc says. If CP can’t open it, set it to “Anyone with the link can view” and send it again.',
    '🎬 Ads Library: your brands’ finished ads, ready to launch (by brand, video or static) — and Particle’s AfterLife library in the second tab.',
  ] },
];

const BRAND_CATEGORY = {
  id: 'brand-partners',
  icon: '🤝',
  label: 'Brand partners',
  color: 'from-amber-400 to-orange-500',
  brandOnly: true,
  sections: [
    {
      id: 'brand-whats-new', icon: '✨', label: 'What’s new / updated',
      summary: `Latest: ${BRAND_WHATS_NEW[0].date} — what changed, newest first.`,
      keywords: ['new', 'updated', 'changes', 'brand', 'partner'],
      content: BRAND_WHATS_NEW.map(w => ({ type: 'guide', title: w.date, steps: w.items })),
    },
    {
      id: 'brand-start', icon: '🚀', label: 'Start here',
      summary: 'What you have in CP and the first thing to do.',
      keywords: ['start', 'welcome', 'monday', 'menu', 'brand'],
      content: [
        { type: 'guide', title: 'Your menu', steps: [
          'Home — where every ticket for your brands is right now, and the latest movement.',
          'Requests — every ticket for your brands, whoever asked: by brand, open or delivered, who asked, video or design.',
          'New ticket — ask the studio for video or design work in plain words (and paste a Google Doc if you have one).',
          'Ads Library — your finished ads, ready to launch, and Particle’s AfterLife library.',
        ]},
        { type: 'guide', title: 'First thing: connect your Monday', steps: [
          'The first time you sign in, CP asks you to connect your Monday — the account you have in Particle’s Monday.',
          'After that, your tickets and comments show on Monday as you, and “Requested by” is you.',
          'Not on Particle’s Monday yet? Ask the studio to add you — until then CP writes your name in the ticket.',
        ]},
        { type: 'tips', items: [
          'You see your brands’ tickets only — never another brand’s.',
          'The studio schedules and moves the work; you follow it and talk to them on the ticket.',
        ]},
      ],
    },
    {
      id: 'brand-tickets', icon: '🎫', label: 'Tickets: ask, follow, talk',
      summary: 'New ticket, the statuses, and writing to the studio.',
      keywords: ['ticket', 'request', 'status', 'comment', 'update', 'google doc', 'review'],
      content: [
        { type: 'guide', title: 'Ask for something', steps: [
          'New ticket → say what you need: the brand, the product, the format and sizes, the deadline, references.',
          'Paste links: Google Docs, Sheets and Slides are read into the brief (set them to “Anyone with the link can view”). Dropbox and Frame.io links stay in the ticket.',
          'Check the form it fills, then send — the ticket lands on the studio’s Monday boards.',
        ]},
        { type: 'guide', title: 'What the statuses mean', steps: [
          'Pending — waiting for the studio to pick it up.',
          'Working — an editor or designer is on it.',
          'In review — a version is ready for you to look at (the Frame.io / Figma link is on the ticket).',
          'Fixes — your notes are being made.',
          'Stuck — something is missing; open it to see what.',
          'Delivered — done; the files are on the ticket and in the Ads Library.',
        ]},
        { type: 'tips', items: [
          'Write your notes on the ticket (open it → the box under the updates) — the editor gets them on Monday right away.',
          'The bell tells you when a ticket moves to review, fixes, stuck or done, and when someone writes on it.',
        ]},
      ],
    },
  ],
};

const CATEGORIES = [
  GROWTH_CATEGORY,
  CREATIVE_CATEGORY,
  BRAND_CATEGORY,
  {
    id: 'getting-started',
    label: 'Getting Started',
    color: 'from-blue-500 to-indigo-500',
    sections: [
      {
        id: 'overview', icon: '🏠', label: 'Overview & Roles',
        summary: 'What CP Panel is, user roles, and how to navigate.',
        keywords: ['login', 'role', 'admin', 'editor', 'viewer', 'intro', 'start', 'begin'],
        content: [
          { type: 'guide', title: 'What is CP Panel?', steps: [
            'CP Panel is a Creative Production management platform for tracking productions, budgets, timelines, cast, scripts, and weekly reports across multiple brands.',
            'Signing in takes two steps: your password, then a 6-digit code from Google Authenticator on your phone. The first time, scan the QR code CP shows and save the ten recovery codes. An admin can reset it for someone who lost their phone: Users → the phone icon next to their name.',
            'Archived on 30 Dec 2026 (hidden, nothing deleted): Call Sheets, People on Set, Suppliers, the card payment form and Product Delivery. Tell Tomer if you need one back.',
            'All data is stored per-brand — switching brands (top-left in sidebar) shows only that brand\'s data.',
            'Hidden on 31 Dec 2026 for 30 days, everything kept: the old Studio tickets list, Settings → Improvements, the Receipts list, script Blocks, Match a video, Approve / Request changes on script links, Swipe’s first card builder and On Air switch, and Medium’s beliefs. Tell Tomer by 30 January if you need one back.',
            'Roles: Admin (everything), Creative (editors and designers), Growth (the growth team), Brand (another brand that orders from the studio). The older roles Editor, Viewer, Studio and Accounting are hidden: nobody has them.',
          ]},
          { type: 'guide', title: 'Switching Brands', steps: [
            'Click the brand logo/name in the top of the sidebar.',
            'Select the brand you want — all pages reload for that brand\'s data.',
            'Your role applies across all brands (no per-brand roles).',
          ]},
        ],
      },
      {
        id: 'navigation', icon: '🧭', label: 'Navigation & Shortcuts',
        summary: 'Keyboard shortcuts, sidebar, global search, dark mode.',
        keywords: ['keyboard', 'shortcut', 'search', 'dark mode', 'navigate', 'sidebar', 'ctrl'],
        content: [
          { type: 'shortcuts', items: [
            { key: 'Ctrl/⌘ + K', action: 'Open Global Search' },
            { key: 'N', action: 'New Production (Dashboard, no input focused)' },
            { key: 'D', action: 'Toggle Dark / Light mode' },
            { key: '/', action: 'Open Global Search' },
            { key: 'Esc', action: 'Close any open modal' },
            { key: '← →', action: 'Navigate weeks (Weekly Reports)' },
          ]},
          { type: 'guide', title: 'Sidebar', steps: [
            'Click any item to navigate. Drag items to reorder — save for yourself or for everyone.',
            'Toggle visibility with the eye icon. On mobile, use the bottom tab bar and "More" menu.',
          ]},
          { type: 'guide', title: 'Global Search (Ctrl+K)', steps: [
            'Searches productions, scripts, budget items and cast members.',
            'Type any part of a name, ID, or keyword — results appear instantly.',
          ]},
          { type: 'guide', title: 'Currency Toggle', steps: [
            'Click $ or ₪ in the header to switch between USD and ILS.',
            'Exchange rates are automatic based on the production\'s delivery date.',
          ]},
        ],
      },
    ],
  },
  {
    id: 'core',
    label: 'Core Features',
    color: 'from-emerald-500 to-teal-500',
    sections: [
      {
        id: 'dashboard', icon: '📋', label: 'Dashboard & Productions',
        summary: 'Three view modes (Table, Cards, Kanban), filters, search, import, and inline editing.',
        keywords: ['production', 'create', 'filter', 'search', 'import', 'column', 'drag', 'reorder', 'new', 'dashboard', 'table', 'card', 'kanban'],
        content: [
          { type: 'guide', title: 'Creating a Production', steps: [
            'Click "+ New" (top-right) or press N when no input is focused.',
            'Fill in Project Name (required), budget, dates, stage, type, and producer.',
            'IDs are auto-generated (e.g. PRD26-24) and cannot be edited.',
          ]},
          { type: 'guide', title: 'View Modes', steps: [
            'Table (☰) — the classic spreadsheet-style table with sortable columns, inline editing, and drag-to-reorder rows.',
            'Cards (▦) — a responsive grid of production cards showing name, stage, type badges, budget progress bar, and dates. Click any card to open it.',
            'Kanban (▥) — productions grouped by stage in swimlane columns. Scroll horizontally to see all stages. Great for tracking workflow.',
            'Switch between views using the toggle in the top-right toolbar. Your preference is saved.',
          ]},
          { type: 'guide', title: 'Table Editing & Columns', steps: [
            'Click the pencil icon to enter row edit mode. Click ✓ to save or ✕ to cancel.',
            'Click the Columns button to show/hide columns. Drag column headers to reorder.',
            'Use Compact mode for a denser view with smaller rows.',
          ]},
          { type: 'guide', title: 'Filtering', steps: [
            'Search by name, ID, producer, or product type.',
            'Filter by Stage or Product Type dropdowns.',
            'Toggle "Hide Completed" to remove finished productions. Filters persist across sessions.',
          ]},
          { type: 'guide', title: 'Importing', steps: [
            'Click the Upload icon. Drop an .xlsx/.csv file.',
            'Map columns, review preview, then confirm import.',
          ]},
          { type: 'guide', title: 'Multi-View Tabs', steps: [
            'Productions — main content area (table/cards/kanban).',
            'Weekly — status reports with approval workflow and presentation mode.',
            'Analysis — charts, KPIs, and budget breakdowns.',
          ]},
        ],
      },
      {
        id: 'production-detail', icon: '🎬', label: 'Production Detail',
        summary: 'The production hub — tabs for budget, people, accounting, gantt, scripts, and more.',
        keywords: ['production', 'detail', 'tab', 'budget', 'overview', 'crew', 'cast', 'taxi'],
        content: [
          { type: 'guide', title: 'Overview', steps: [
            'Hero card shows stage, name, ID, type, producer, dates, and budget summary.',
            'Click stage or name to edit inline. Budget card shows progress bar (green/orange/red).',
          ]},
          { type: 'guide', title: 'Tabs', steps: [
            'Budget Table, Cast, Payments, Financial, Finance, Links, Scripts, Updates, History, Gantt.',
            'Click the gear icon to rearrange, show/hide, and save tab layout for yourself or everyone.',
          ]},
          { type: 'guide', title: 'Taxi Wizard', steps: [
            'For Shoot-type productions. Click the Taxi icon to coordinate transport logistics across crew and cast.',
          ]},
        ],
      },
      {
        id: 'weekly', icon: '📅', label: 'Weekly Reports',
        summary: 'Weekly status reports with per-production status, comments, and presentation mode.',
        keywords: ['weekly', 'report', 'status', 'presentation', 'approve'],
        content: [
          { type: 'guide', title: 'Reports', steps: [
            'Navigate weeks with ← → arrows. Set status per production: On Track, Pending, At Risk, Blocked, Completed.',
            'Add notes, curate team comments, attach links. Use presentation mode for stakeholder reviews.',
          ]},
        ],
      },
      {
        id: 'analysis', icon: '📊', label: 'Analysis & Charts',
        summary: 'KPI cards, production distribution, budget breakdown, casting risk overview.',
        keywords: ['analysis', 'chart', 'kpi', 'budget', 'breakdown', 'casting'],
        content: [
          { type: 'guide', title: 'Dashboard Analytics', steps: [
            'KPI cards: Productions count, Completion rate, Total budget, Total spend.',
            'Charts: By Production Type (donut), By Stage (bar), By Month (bar), By Product Type (bar), Budget Breakdown (grouped bar), Casting Renewals (risk table).',
            'Switch years with the year selector.',
          ]},
        ],
      },
      {
        id: 'links', icon: '🔗', label: 'Links',
        summary: 'External resource links per production with categories and copy-to-clipboard.',
        keywords: ['link', 'url', 'resource', 'category'],
        content: [
          { type: 'guide', title: 'Links', steps: [
            'Toggle List or Card view. Filter by production, category, or search.',
            'Copy links to clipboard. Edit or delete inline. Links group by category in card view.',
          ]},
        ],
      },
    ],
  },
  {
    id: 'creative',
    label: 'Creative Tools',
    color: 'from-purple-500 to-pink-500',
    hideFor: ['accounting'],
    sections: [
      {
        id: 'scripts', icon: '📜', label: 'Scripts & Storyboards',
        summary: 'Scene-based script editor with Script, VO, Storyboard and Shoot Mode views, AI writing tools, import, sharing and comments.',
        keywords: ['script', 'storyboard', 'scene', 'what we see', 'hear', 'draft', 'review', 'approve', 'share', 'import'],
        content: [
          { type: 'guide', title: 'Creating Scripts', steps: [
            'Scripts → New Script opens one box: describe the spot, paste a script, drop a file (PDF, DOCX, TXT, .fountain, .fdx) or paste a Google Docs / Slides or Monday ticket link. A chip shows what it understood — switch between “import” and “write from this brief” if needed.',
            'From a brief: confirm product, length, angle and call to action, pick one of three options, then edit the scenes. “New version of a script” rewrites an existing one in a direction you give.',
            'The preview lets you rename, pick the production (it guesses from the name), merge / split / reorder scenes and move text between What we see and What we hear. Pictures in a Word file or a PDF become the scenes’ frames; the original file is kept (Original file in the editor).',
            'After Create, Shoot Mode starts drawing the storyboard by itself. “Blank script” still starts empty.',
          ]},
          { type: 'guide', title: 'Scene Editor', steps: [
            'Columns: Location, What We See, What We Hear, Visuals, Duration.',
            'Rich text editing (bold, italic, colors). Drag scenes to reorder. Toggle column visibility.',
          ]},
          { type: 'guide', title: 'Views', steps: [
            'Script — the editing table (or a document). VO — the voiceover with timecodes. Storyboard — Scenes (one frame per scene, Play) and Shots (Shoot Mode: the shots you’ll film, the shot list, On set). A scene without pictures of its own shows its shots’ frames — in Storyboard and in the Script view’s Visuals column.',
            'View menu (Script view): Layout — Table or Document (a page you write top to bottom), row size (Compact / Normal / Roomy), which columns show, keyboard hints. Listen plays the voiceover; Present shows the storyboard full screen.',
            'Keyboard: ⌘↵ adds a scene below the one you’re in; ⌘⇧↑ / ⌘⇧↓ moves it.',
          ]},
          { type: 'guide', title: 'Shoot Mode (Storyboard → Shots)', steps: [
            'Claude breaks every scene into camera shots (1A, 1B, 2A…) with size, angle, move, lens, action, the VO over it, on-screen text and seconds, and plans set-ups in shooting order.',
            'Each shot gets a frame on Higgsfield — Drawn (pencil storyboard) or Photo-real, 16:9 or 9:16 — with the same people throughout and the real product only in shots that show it. Camera moves are drawn as arrows on the panel. The first frame of each scene also shows in Scenes.',
            'New scripts draw it by themselves, drawn or photo-real as picked when creating (or “Not now”). Otherwise: Storyboard → “Draw the storyboard” → pick the look, the shape, the references and the engine.',
            'References: product photos (else the catalog photos of the product), people (name each after the character — unnamed photos go to shots with people) and a look picture (mood, light, colour — never copied). Saved with the script; new and redrawn frames use them.',
            'On a panel: Redraw (with your own words), Edit the shot, Lock the frame (kept when you re-break), move earlier / later. “Re-break” when the script changes.',
            'Shot list: shooting order by set-up with cast, props, wardrobe and minutes. PDF prints the storyboard and the shot list; CSV opens in a spreadsheet.',
          ]},
          { type: 'guide', title: 'AI writing tools', steps: [
            'Select words in a scene: the toolbar shows Shorter, Punchier, 3 options, Fix and עב (Hebrew). Pick a suggestion to replace the words.',
            'Tools → Fit to length: tightens the VO to a target (15–90s) and shows each change before you apply it.',
            'Tools → Check the script: spelling, brand names (Gravité, Clearstep…), risky claims and unclear direction, with one-click fixes.',
          ]},
          { type: 'guide', title: 'Status & Sharing', steps: [
            'Saving is automatic. If someone else changed the script after you opened it, a red bar says who and when: “Open the newest” shows their text, “Use mine instead” saves yours. Both texts are kept in Versions. “Not saved” means the save didn’t go through. Keep the page open, CP keeps trying.',
            'Draft → Review → Approved → In production (Archived for old scripts). The Scripts home shows every script as a card with its status, first frame and progress; filter by status, product, production or owner.',
            'Approved scripts get Hand off: link the production, add the crew note and links, post to the Monday ticket (only when you click), download the frames — then In production. Results shows the linked Meta creatives’ and TV codes’ spend, ROAS and CPA.',
            'On set (Shoot Mode → On set, or /scripts/<id>/set): the shot list on a phone, ticks saved even with a bad signal.',
            'Share: make links with a role (View, Comment, Suggest edits, Edit), an expiry, an optional password and which views they show; see who opened them; turn a link off any time. Links work without login.',
            ...(shown('script-approvals') ? ['On a Comment / Suggest / Edit link the client can Approve (stamps an approved version, sets Approved, notifies you) or Request changes (needs a note, sets Review). The share page shows “Approved by … on …”, and the dialog keeps the approval history.'] : []),
            'When someone edits through a link, CP first saves the script as it was before them. Versions has it, once per sitting.',
            '⋯ → Export PDF prints a branded pack — cover, script, storyboard and, with Shoot Mode, the shot board and shot list — use “Save as PDF”. Share links have the same pack under Download.',
          ]},
          { type: 'guide', title: 'Comments & Versions', steps: [
            'Select text to attach comments. Type @ to tag a person (they get a CP notification); assign a comment with an optional due date; “Suggest edit” proposes new wording that the writer accepts or rejects.',
            'Comments inbox (the speech-bubble button by Scripts): Needs my reply · Assigned to me · All open · Resolved, grouped by script, with reply and resolve inline.',
            'Notes on a frame: “Note” on a Storyboard card, “Add note” in Play or on a Shoot Mode frame, then click the spot. The number pin opens its thread. Tags and assignments also come as a Slack message.',
            'On a share link that allows comments, clients can pin notes on frames and @mention the people already on the script.',
            'Version History tracks all changes — name a version, Compare any version with now word by word, Restore.',
          ]},
          { type: 'guide', title: 'AI Generation', steps: [
            'Provide product name, tone, duration, scene count, and description.',
            'Add up to 3 reference URLs or files. Preview before accepting.',
          ]},
        ],
      },
      {
        id: 'ai-images', icon: '🎨', label: 'AI Image Generation',
        summary: 'Storyboard images with character IDENTITY LOCK, product consistency, and style references.',
        keywords: ['ai', 'image', 'generate', 'character', 'product', 'reference', 'wizard', 'split', 'block'],
        content: [
          { type: 'guide', title: 'Image Wizard', steps: [
            'Click AI on a scene or "Generate All". 4-step wizard: Characters → Product → Style → Generate.',
            'Upload actor photos for 1:1 visual reference (sent directly to AI, not just described).',
            'Upload product photos (up to 3) for exact replication. Add reference images (up to 5) for mood/style.',
          ]},
          { type: 'guide', title: 'Split', steps: [
            'Click Split to break a scene into shots. Add break points manually or use AI suggestions.',
            'Edit each shot\'s text, then apply. Optionally generate images per shot.',
          ]},
          ...(shown('script-blocks') ? [{ type: 'guide', title: 'Universal Blocks', steps: [
            'Reusable scene templates (CTA, Intro, Disclaimer). Click Blocks in toolbar.',
            'Insert blocks with one click. Create new blocks from selected scenes with free-text categories.',
          ]}] : []),
          { type: 'guide', title: 'Regeneration', steps: [
            'Click an image to regenerate: Same prompt, Edit prompt, or Reference image.',
            'Use Image Setup (toolbar) to re-edit characters/product/style anytime.',
          ]},
        ],
      },
      {
        id: 'voiceover', icon: '🎙️', label: 'Voice Over (VO)',
        summary: 'ElevenLabs synthesis, mute non-spoken text, commercial timing with per-scene segments.',
        keywords: ['voice', 'vo', 'tts', 'elevenlabs', 'mute', 'timer', 'duration', 'play'],
        content: [
          { type: 'guide', title: 'Playback', steps: [
            'Click Play next to any scene\'s What We Hear. Switch to VO view for a dedicated experience.',
            'Download Full VO as MP3. Voice Picker shows all ElevenLabs voices with speed/stability controls.',
          ]},
          { type: 'guide', title: 'Muting Text', steps: [
            'Select non-spoken text (like "NEW AI VO:"). Click 🔇 Mute in the format toolbar.',
            'Muted text appears gray with strikethrough. Excluded from TTS and duration calculations.',
          ]},
          { type: 'guide', title: 'Timing Bar', steps: [
            'Segmented by scene with hover tooltips. Color-coded: green (on target), amber (over), red (too long).',
            'Set target: 15s, 30s, 60s presets or type a custom value. Speed adjustments affect all timings.',
          ]},
          { type: 'tips', items: [
            '[Brackets] and (parentheses) are automatically stripped from VO playback.',
            'Use Mute for any text visible in the script but not spoken.',
            'VO view shows word count, per-scene duration, and cumulative timecodes.',
          ]},
        ],
      },
      {
        id: 'gantt', icon: '📊', label: 'Gantt / Timelines',
        summary: 'Timeline views per production and across all productions.',
        keywords: ['gantt', 'timeline', 'schedule', 'task', 'sync'],
        content: [
          { type: 'guide', title: 'Gantt', steps: [
            'Each production has a Gantt tab. Global Gantts page shows all together.',
            'Create/edit tasks on the timeline. Sync-to-dates updates production dates from milestones.',
          ]},
        ],
      },
      {
        id: 'casting', icon: '⭐', label: 'Casting & Rights',
        summary: 'Contract tracking, usage rights, risk badges, daily automation checks.',
        keywords: ['cast', 'rights', 'contract', 'expiry', 'actor', 'model', 'overdue', 'automation'],
        content: [
          { type: 'guide', title: 'Cast Management', steps: [
            'Add cast with: photo, name, role, contract period, usage rights (Any Use/Digital/TV/Stills/OOH), contract file.',
            'Three views: By Status, By Expiry Date (red/orange highlighting), By Rights Type.',
          ]},
          { type: 'guide', title: 'Automations', steps: [
            'Daily check at 8:00 AM detects overdue (red), close to overdue (orange), and newly started (blue).',
            'Manual trigger with "Run Automations". Sidebar badge shows at-risk count.',
          ]},
        ],
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance & Admin',
    color: 'from-amber-500 to-orange-500',
    sections: [
      {
        id: 'financial', icon: '💰', label: 'Financial Overview',
        summary: 'Annual budgets, KPIs, production-level ledger, category breakdowns.',
        keywords: ['financial', 'budget', 'kpi', 'spend', 'variance', 'annual'],
        content: [
          { type: 'guide', title: 'Financial', steps: [
            'KPI cards: Total Budget, Spend, Variance, Unallocated. Set Yearly Budget inline.',
            'Views: Overview (KPIs), Category breakdown, Production Ledger (expandable per production).',
          ]},
        ],
      },
      {
        id: 'accounting', icon: '📒', label: 'Accounting',
        summary: 'Payment tracking with payer workflow and export.',
        keywords: ['accounting', 'payment', 'paid', 'pending', 'receipt', 'payer', 'export'],
        content: [
          { type: 'guide', title: 'Payments', steps: [
            'Status: Not Paid → Pending → Paid. Open confirmation modal to set payer, date, amount.',
            'Two views: By Production (grouped) and Full Table (flat). Filter by status, production, search.',
            'Edit invoice and proof links inline. Export to CSV.',
          ]},
        ],
      },
      {
        id: 'invoices', icon: '🧾', label: 'Invoices',
        summary: 'Invoice lifecycle with 48-hour rule and print/PDF support.',
        keywords: ['invoice', 'receipt', '48 hour', 'print', 'status'],
        content: [
          { type: 'guide', title: 'Invoices', steps: [
            'Status: Pending → Sent → Received → Paid. Grouped by production.',
            'Invoice type (Israeli/American/Other), auto due date, notes. Print with Ctrl/⌘+P.',
            ...(shown('receipts') ? ['Receipts tab for managing receipt links.'] : ['Receipt links are on the budget lines of each production.']),
          ]},
          { type: 'tips', items: ['48-hour rule enforced — process invoices within 48h of payment.'] },
        ],
      },
      {
        id: 'contracts', icon: '📝', label: 'Contracts',
        summary: 'Contract tracking with status badges and Google Drive integration.',
        keywords: ['contract', 'sign', 'approve', 'drive'],
        content: [
          { type: 'guide', title: 'Contracts', steps: [
            'Filter by status: In Progress, Approved, Signed, Rejected.',
            'Click row to edit details. Delete with optional Google Drive file removal.',
          ]},
        ],
      },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    color: 'from-red-500 to-rose-500',
    adminOnly: true,
    sections: [
      {
        id: 'users', icon: '👥', label: 'Users & Groups',
        summary: 'Invite users, assign roles, manage groups and page-level access.',
        keywords: ['user', 'invite', 'role', 'group', 'permission', 'password'],
        content: [
          { type: 'guide', title: 'Users', steps: [
            'Create User → name, email, role. Temporary password generated (copy & share).',
            'Toggle brand access per user. Reset passwords, deactivate, delete, or restore.',
          ]},
          { type: 'guide', title: 'Groups', steps: [
            'Create groups with role and members. Set page-level access per group.',
          ]},
        ],
      },
      {
        id: 'settings', icon: '⚙️', label: 'Settings',
        summary: 'List customization, integrations, branding, connection health, AI spend.',
        keywords: ['settings', 'stage', 'type', 'list', 'integration', 'drive', 'monday', 'branding', 'ticket', 'connection', 'health', 'not working', 'ai', 'spend', 'limit', 'cost', 'credits'],
        content: [
          { type: 'guide', title: 'Lists', steps: [
            'Customize: Stages, Statuses, Product Types, Crew Positions, Dealer Types, Payment Methods, Invoice Types.',
            'Add, edit, delete, reorder. Some support color assignment. Reset to defaults.',
          ]},
          { type: 'guide', title: 'Integrations', steps: [
            'Google Drive: Connect, backup config, manual sync.',
            'Recovery key (super admin): opens a locked database backup if the server is lost. Keep it in a password manager.',
            'Monday.com: Board/Workspace/Group IDs for Studio Tickets.',
          ]},
          { type: 'guide', title: 'Connection health (admins)', steps: [
            'Shows whether every service CP needs works: Monday, Frame.io, Figma, Dropbox, Google, Slack, BambooHR, the AI services, the TV numbers, and CP’s own backups and workers.',
            'CP looks by itself every few minutes. When something stops, admins get a notification that says what it affects and how to fix it, and another one when it works again.',
            'Problems are at the top, with a button that opens the right place to fix them. “Check now” looks at everything at once.',
          ]},
          { type: 'guide', title: 'AI spend (admins)', steps: [
            'Shows what CP pays for AI (Claude, Gemini, voices and pictures), per month and per day, and which part of CP used it. Click a part to see its features.',
            'Monthly limit: write an amount in dollars. When the month reaches it, CP starts no more paid AI until the 1st or until you raise it. A brief or check that’s already running finishes; the next ones wait and continue by themselves. Admins get a message at 80% and at the limit.',
            'The whole team in Higgsfield: the credits everyone used this month, per day and per model. People make these in Higgsfield itself, so CP’s limit doesn’t stop them.',
          ]},
          { type: 'guide', title: 'Branding', steps: [
            'Set colors (primary, secondary, accent), upload logo, choose font.',
          ]},
          { type: 'guide', title: 'Tickets', steps: [
            'Submit bugs/feature requests with priority and category. Track status.',
          ]},
        ],
      },
      {
        id: 'history', icon: '📜', label: 'History & Audit',
        summary: 'Full change log with filters by field, user, date. Restore old values.',
        keywords: ['history', 'audit', 'change', 'restore', 'undo', 'log'],
        content: [
          { type: 'guide', title: 'History', steps: [
            'Shows every change: time, production, field, old → new value, who.',
            'Filter by text, field, user, production, date range.',
            'Click Restore on any entry to revert. Confirmation shows current vs. restored value.',
          ]},
        ],
      },
      {
        id: 'team-activity', icon: '👥', label: 'Team activity — every move',
        summary: 'Live: what everyone did in CP, who’s online now, and a quiet notification for each move.',
        keywords: ['activity', 'team', 'audit', 'online', 'moves', 'who did what', 'log'],
        content: [
          { type: 'guide', title: 'Team activity (Admin menu → Activity)', steps: [
            'Everyone but the super admin is logged: sign-ins, every page opened, task moves (“Moved a task to Review”), updates, delivery links, tickets, briefs, clock in / out and time off, password reveals / copies / edits, and any other change (“Changed something in Contracts”).',
            '“Online now” — who used CP in the last 5 minutes. The page refreshes itself every 20 seconds.',
            'Filter: Everything · Moves only · Tasks · Clock & time off · Passwords · Pages. Click a person to see only them.',
          ]},
          { type: 'tips', items: [
            'Each move also lands in your 🔔 under “Team moves” (quietly — no pop-up). Turn it off in 🔔 → ⚙️ → “Every move of the team”.',
            'Opening the same page twice within 10 minutes counts once.',
          ]},
        ],
      },
      {
        id: 'my-employees', icon: '👥', label: 'My HR → My employees',
        summary: 'The month so far for everyone: hours vs. expected with %, vacation left, days off, approvals — and each person’s days read for you, with their tickets.',
        keywords: ['employees', 'team', 'hours', 'timesheet', 'vacation', 'sick', 'approve', 'percent', 'month', 'payroll', 'csv'],
        content: [
          { type: 'guide', title: 'My HR → My employees (admins)', steps: [
            'Pick a month (◀ ▶). Top: the team’s %, hours clocked vs. expected, days off, missing days, forgotten clock-outs.',
            '“Who did more, who did less”: each person’s hours on finished days against what’s expected (8h 36m Sun–Wed, 7h 36m Thu, without days off) — the bar, the %, the line for “expected so far”, a small calendar of the month (darker = more hours; teal = vacation, red = sick), hours left to the month’s target, vacation left, and badges for missing days / no clock-out. Sort by %, hours, days off or vacation left.',
            'Click someone → their days read for you: “Full day: 8h 30m (09:10–17:40). Worked on Face Cream | Hook test (5h)… Moved X → Review at 15:20.” with the tickets behind each day and the tickets of the whole period ranked by hours (Working while clocked in). Last 2 weeks / this month / last month.',
            'Waiting for you: approve or deny time off — each request shows how much vacation they have left and who else is out then.',
            'CSV for the month — hours, %, days, vacation left for everyone (payroll-ready).',
          ]},
          { type: 'tips', items: [
            '“Not in Working on any task” on a day means the clock and the board don’t match — reviews, fixes, meetings, or a status nobody moved.',
            'Everyone sees who’s away in My Studio (today, coming up, and on the Week view). Only admins see if it’s vacation or sick leave.',
          ]},
        ],
      },
      {
        id: 'approve-timesheets', icon: '✅', label: 'Team HR → Approve timesheets',
        summary: 'Once a month: who finished their full-time hours, the weird days with that day’s tickets and time off, and the approval in BambooHR.',
        keywords: ['timesheet', 'approve', 'month', 'hours', 'full time', 'bamboohr', 'missing', 'overtime', 'vacation', 'sick'],
        content: [
          { type: 'guide', title: 'Team HR → Approve timesheets', steps: [
            'It opens on the month that waits for you. Each person: hours worked + time off against the full-time month, and what needs a look.',
            'Open someone → the weird days: 2 hours more or less than normal, no hours and no time off, no clock-out, weekend work, hours on a day off — with the tickets they worked on that day.',
            '“It’s fine” (with a note if you like) clears a day. If its hours change later in BambooHR, it comes back.',
            '“Ask … to check these” sends that person a CP notification with the days. They fix the hours in BambooHR.',
            '“Approve the clear ones” approves everyone with full hours and nothing open. The rest are approved one by one.',
          ]},
          { type: 'tips', items: [
            'Only the manager whose BambooHR is connected sees this tab, with the people who report to them. The approval is saved in BambooHR under their name and can only be undone there.',
            'BambooHR opens a month for approval once it’s over. On the first five days of a month CP reminds you at 10:00 while timesheets wait.',
            'A full day is 8h 36m Sun–Wed and 7h 36m Thu, 42h a week. A month asks for its own workdays: 182h on average, 192h 48m in December 2026. Open someone to see how their hours are counted. BambooHR counts a day off as 8h, so its total can differ a little from CP’s.',
            'Someone part time? Change “Normal day” in their details.',
          ]},
        ],
      },
      {
        id: 'team-hr', icon: '⏱', label: 'Team HR (BambooHR)',
        summary: 'Who’s in, hours, time-off requests and who’s out — the whole team, live from BambooHR.',
        keywords: ['hr', 'bamboo', 'bamboohr', 'clock', 'timesheet', 'vacation', 'time off', 'approve', 'who is out'],
        content: [
          { type: 'guide', title: 'Admin menu → Team HR', steps: [
            'Waiting for you — time-off requests: Approve / Deny (with an optional note). The person gets a CP notification.',
            'Today — In now · Not in yet · Done for today · Off today, with times.',
            'Timesheet — hours per person per day (Sun–Thu), totals against a full day (8h 36m Sun–Wed, 7h 36m Thu); ◀ ▶ for other weeks. Amber = under, missing days stand out.',
            'Who’s out — the next 30 days, holidays included. Connected to CP — who connected My HR and Monday, with a message you can send them.',
          ]},
          { type: 'tips', items: [
            'It uses the company BambooHR connection (Studio → Connections), so approvals show in BambooHR as that key’s owner.',
            'Everyone else uses My HR with their own key: clock in / out, time off, reminders at 10:00 and 19:00.',
          ]},
        ],
      },
      {
        id: 'time-tracking', icon: '⏳', label: 'Time tracking — request to delivery',
        summary: 'How long tasks really take: status by status, and the hours actually worked (Working while clocked in).',
        keywords: ['time', 'tracking', 'hours', 'lead time', 'worked', 'utilization', 'review rounds', 'productivity'],
        content: [
          { type: 'guide', title: 'Left menu → Time tracking', steps: [
            'Pick a range (this week … last 90 days, or custom), Video / Design, and filter by person, product, type, requester or campaign — the link keeps the filters, so you can share a view.',
            'Key numbers: tasks delivered, median lead time (request → approved), median worked hours, review rounds, on time %, utilization (time with a task in Working while clocked in ÷ time clocked in).',
            'Where the time goes — waiting, working, review, fixes, stuck, paused. People, types and products — sortable. “Took much longer than usual” — over twice the usual worked time for its type.',
            'Each task has a status strip (hover for each step); Download CSV for everything.',
          ]},
          { type: 'tips', items: [
            '“Worked” = time in Working while the person on the task was clocked in on BambooHR. Without clock data it’s estimated from working hours (Sun–Thu 09:00–19:00) and marked ≈.',
            'The first load of a long range can take a while (it reads every status change) — after that it’s cached for 25 minutes; Refresh re-reads.',
            'Every task panel shows its own “Time on this task”. The Studio’s Time tab is the quick view; this is the detailed one.',
          ]},
        ],
      },
      {
        id: 'passwords', icon: '🔑', label: 'Studio passwords',
        summary: 'The Access Passwords boards (Particle + Blurr) in CP — the creative team, the studio, producers and admins.',
        keywords: ['password', 'passwords', 'login', 'access', 'credentials', 'subscriptions'],
        content: [
          { type: 'guide', title: 'How it works', steps: [
            'Left menu → Studio passwords. It reads and writes the Monday boards live — nothing is copied into CP.',
            'Passwords stay hidden until someone presses 👁 (20 seconds) or Copy. Every reveal, copy, edit and add is logged — “Who opened what” (admins) shows it.',
            'Producers and admins also see $/month and credits, and the monthly total; the creative team doesn’t see money.',
          ]},
        ],
      },
      {
        id: 'studio', icon: '🎬', label: 'Studio Tickets',
        summary: 'Monday.com integration for video/design project tracking.',
        keywords: ['studio', 'monday', 'ticket', 'video', 'design', 'brief', 'connect monday', 'schedule', 'workload', 'comment', 'as you'],
        particleOnly: true,
        content: [
          { type: 'guide', title: 'Studio', steps: [
            'Syncs with Monday.com Video and Design boards. Filter by type (All/Video/Design/TV), requester, production.',
            'Generate AI Brief from item data. Copy brief. Sync to Gantt. View updates. Open in Monday.',
            'Completed/Archived groups auto-collapse.',
            'Task panel → Brief & updates: type @ (or the @ button) to tag someone — they get a real Monday mention. Links inside updates (e.g. “Uploaded on Dropbox folder”) are blue and open in a new tab.',
            'Connect your Monday (the chip at the top of the Studio): then what you schedule, reassign, move, archive and comment here shows on Monday as you — your name in its activity, your comments without the “via CP Studio” line. Not connected, CP’s account does it and signs comments with your name.',
            'Workload → Suggestions: when someone starts a task off its planned dates, or a day gets too full, CP suggests dates. Nothing changes on Monday until you click Move (one task) or Move all. Leave it with ✕ and it isn’t suggested again for 10 working days. Tasks whose dates someone changed in the last 5 working days, critical work and work due within 2 days are left alone, and nothing goes past its deadline. The change shows on Monday as you, the person whose waiting task moved gets a notification, and Undo is under “Moved in the last 7 days”.',
            'Workload → move several tasks at once: ⌘-click (Ctrl-click on Windows) the bars you want — or press Select and just click them. Shift-click picks a task and everything after it on that person’s timeline (to push someone’s whole queue). A bar comes up at the bottom: how many workdays, Earlier or Later (or 1 day / 1 week / 2 weeks, or “start on” a date for the earliest one). Fri and Sat are skipped and each task keeps its length. Dashed outlines show where each lands before anything changes; ← → nudge a workday (Shift: a week), Enter moves, Esc lets go. You can also drag any picked bar and the rest follow. A task that would start or end on someone’s day off stays put, and the bar warns when one would end after its deadline. One Undo puts them all back.',
          ]},
          { type: 'tips', items: ['Available for the Particle brand only.', 'Green chip = connected (“Monday: Omer”). If Monday stops accepting your connection, CP’s account does the change and the message says so — reconnect from the chip.'] },
        ],
      },
      {
        id: 'on-air', icon: '📡', label: 'On Air (TV + Meta)',
        summary: 'What’s running right now — TV from Particle Brain (hourly) and the agency’s daily report (read from Gmail at 17:00), Meta from AfterLife.',
        keywords: ['on air', 'onair', 'tv', 'meta', 'live', 'spots', 'agency', 'lbd2c', 'report', 'mer', 'roas', 'ctr', 'aov', 'thumbstop', 'networks', 'gmail', 'brain', 'particle brain', 'sessions', 'store', 'promo code'],
        particleOnly: true,
        content: [
          { type: 'guide', title: 'TV — Particle Brain', steps: [
            'Particle Brain keeps a copy of the agency’s TV data (spend, orders, revenue per product per day, split by station, creative, time of day and market; TV-attributed site visits and store orders) from January 2024 on. CP copies it every hour at :25, the last 45 days every night, and the whole history once.',
            'When Brain has a product, its numbers drive the page: Day / Week / Month totals, the charts (13 months back), every spot’s numbers and first airing, Where it works / When it works / Markets, and the What TV brought in strip. A running week or month is compared with the same days of the one before.',
            'CP reads Brain through AfterLife (AfterLife holds the Brain key; CP never stores it). If Brain doesn’t answer, editors see a short notice and the page keeps the last good copy.',
            '“Read now” reads Brain and the mailbox at once.',
          ]},
          { type: 'guide', title: 'TV — the agency’s daily report', steps: [
            'Every day at 17:00 (catch-ups at 18:30 and 21:00 if a report is missing) CP reads the agency’s emails: the daily “Particle … Campaign” reports, their replies, and the new creatives the team emails them.',
            'Per product: this week’s spend, orders, MER, AOV and CPO with yesterday’s numbers, spend and MER per day, and the last weeks.',
            'On air now: every spot by its creative code — spend, share of the week, orders, MER, CPO, AOV, stations, what moved since the previous report, and NEW for spots first seen in the last 7 days.',
            'Each code is matched to the TV Library commercial with the same code: our name for it in the CP, its production (PRD number + name, click to open it), its poster and play button — with the agency’s own name and code underneath. The Library’s green “On air” dot follows the report.',
            'From us to the networks: creatives emailed to the agency → the agency confirmed (and to which networks) → first seen on air.',
            'The agency’s Excel files (with most daily reports): the RBD sheet — every aired spot since January — gives each creative’s real numbers per day / week / month, when and where it first aired, and the stations and times of day that work; the Future sheet gives what’s booked this week and which creatives rotate (“Coming up” = booked, not aired yet). CP keeps the newest of each per product.',
            'Replies in a report’s thread are read as replies, never as the day’s report.',
            'Editors and admins can press “Read now” to read the mailbox immediately.',
          ]},
          { type: 'guide', title: 'Day / Week / Month', steps: [
            'One switch at the top for both tabs. TV: yesterday vs the day before, this week vs last week, this month vs last month (months group the agency’s weeks by the week they start). Meta: the newest day, the last 7 days and the last 4 weeks, each against the period before.',
            'Each tab opens with a short written summary of what happened; charts toggle between Spend / Orders / MER (TV) or Spend / ROAS (Meta). Striped bars = a period still running.',
          ]},
          { type: 'guide', title: 'Meta — from AfterLife', steps: [
            'Spend and ROAS for the period, ads live now (video · static) and ads that started, with a chart per day, week or month.',
            'What’s working / Needs a look: the live ads furthest above and below our usual, with the reason in one line.',
            'Click any ad to open it: the real video plays (or the static shows), its ad copy, its numbers for Day / Week / Month, what makes it different, and where it sits against our videos or statics on every measure. “AfterLife view” shows its AfterLife page right inside CP; “AfterLife” and “Ads Manager” open them in a new tab.',
            'Our averages this year — Video team, Design team and Externals side by side: ROAS, CTR, thumb-stop, hold, average watch, watched-half, AOV, CPA, CPM.',
            'Video ads | Static ads: the list is split by format, each with our internal average for that format on top.',
            'Every live creative: maker and team, product, campaign, start day, 7-day spend with daily bars, this week’s ROAS and CTR against last week, and its numbers since it started against our average (+38% / −20%).',
            'Insights: what makes it different from what we usually make — top / bottom 10% of our videos or statics on a metric, “stops the scroll then loses them” (high thumb-stop, low hold), “gets the click, not the sale” (high CTR, low ROAS), “few clicks but they buy”, bigger baskets. Under $150 or 5,000 impressions it says it’s too early.',
            'Sort by “Stands out most” to see the creatives furthest from our average first.',
          ]},
          { type: 'tips', items: [
            'Setup (once, admin): Settings → reconnect Google — it adds read-only Gmail access. Nothing is sent, labelled or changed in the mailbox.',
            'Comparisons use the internal team only (video editors + designers) — video with video, static with static. Externals (Grapevine, outside creators) are shown for reference. Thumb-stop and hook rate are the same measure here: 3-second views ÷ impressions.',
            'The growth team sees the TV side only.',
          ]},
        ],
      },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    color: 'from-gray-500 to-gray-600',
    sections: [
      {
        id: 'faq', icon: '❓', label: 'FAQ',
        summary: 'Frequently asked questions.',
        keywords: ['faq', 'question', 'help', 'how', 'why', 'problem'],
        content: [
          { type: 'faq', items: [
            { q: 'How do I reset my password?', a: 'Click "Forgot password?" on the login screen.' },
            { q: 'Can I export to Excel?', a: 'Financial and Accounting pages have export. Full Dashboard export is planned.' },
            { q: 'Can two people edit simultaneously?', a: 'No real-time sync — last save wins. Communicate with your team.' },
            { q: 'How do I archive a production?', a: 'Set stage to "Completed". Use "Hide Completed" to clean the view.' },
            { q: 'How do I undo a change?', a: 'Use the History page — find the change and click Restore.' },
            { q: 'Why can\'t I see some pages?', a: 'Some are Admin-only or brand-specific. Ask your admin.' },
            { q: 'How do I mark text as non-spoken?', a: 'Select text in What We Hear → click 🔇 Mute in the format toolbar.' },
            { q: 'How do AI images use my actor photos?', a: 'Photos are sent directly to the AI with IDENTITY LOCK precision — not just described.' },
            ...(shown('script-blocks') ? [{ q: 'What are Universal Blocks?', a: 'Reusable scene templates you can save and insert into any script with one click.' }] : []),
            { q: 'What\'s the difference between Cards and Kanban?', a: 'Cards show a grid of production cards. Kanban groups them by stage in columns.' },
          ]},
        ],
      },
      {
        id: 'changelog', icon: '📦', label: 'Changelog',
        summary: 'Version history.',
        keywords: ['changelog', 'version', 'update', 'release', 'new', 'fix'],
        content: [
          { type: 'guide', title: 'v2.1 — April 2026', steps: [
            '🎬 Video-to-Script Matching — upload MP4, YouTube URL, or Google Drive link. AI matches video frames to script scenes by audio + visual content.',
            '📋 Clipboard Paste — Ctrl+V images directly into storyboard visuals.',
            '📄 PDF Export — print-optimized script output from More menu.',
            '🔊 Voice Picker — search by name, filter by gender (male/female), stability explanation.',
            '🔊 Share Page VO — Play per-scene and Play All now work on public share links.',
            '🔒 Production Lock — lock completed productions, only admins can edit.',
            '🗑️ Delete Production — cascade cleanup with confirmation modal.',
            '🏷️ Biomella Brand — red theme, Epilogue font, full CSS variables.',
            '🖼️ Logo Upload — upload to Google Drive, auto-save, shows in sidebar.',
            '🎨 Sidebar Color — customizable via Settings brand colors.',
            '💾 Dropbox Backup Fix — missing API keys added, 3x retry.',
            '🔐 Security — requireEditor on all routes, DOMPurify XSS, password 8+ chars.',
          ]},
          { type: 'guide', title: 'v2.1 — April 2026', steps: [
            '📜 Scripts & Storyboards — scene editor, 3 views, AI generation, import, sharing, comments, versions.',
            '🎨 AI Image Generation — IDENTITY LOCK, product consistency, storyboard continuity, reference images.',
            '🎙️ Voice Over — ElevenLabs, mute non-spoken text, segmented timing bar.',
            '✂️ Split Modal — by sentence + AI suggest, save as Universal Block.',
            '📦 Universal Blocks — reusable scene templates with categories.',
            '💬 AI Chat — Claude conversation panel for script refinement.',
            '▦ Cards + ▥ Kanban — new Dashboard views.',
            '📖 Manual v2.1 — card-based help center with role-aware visibility.',
          ]},
          { type: 'guide', title: 'v1.9 — March 2026', steps: [
            '🌙 Dark mode. 🔍 Global Search. 📖 Manual (first version). 📱 Mobile "More" menu. 💾 Filter persistence. 🔐 Security hardening. ⌨️ Shortcuts.',
          ]},
          { type: 'guide', title: 'v1.8 — February 2026', steps: [
            '📅 Weekly Reports. ⭐ Casting & Rights. 📊 Supplier Dashboard. 🗂️ Column management. 💱 Currency toggle.',
          ]},
          { type: 'guide', title: 'v1.7 and earlier', steps: [
            'Gantt, Call Sheets, Links, Suppliers, Contracts, Financial, Accounting, Invoices, Import, Core production management, Users, Settings, Multi-brand theming, Mobile layout.',
          ]},
        ],
      },
    ],
  },
];

// ─── UI Components ────────────────────────────────────────────────────────────

function FaqItem({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
      <button className="w-full flex items-center justify-between px-4 py-3 text-left text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors" onClick={() => setOpen(o => !o)}>
        <span>{q}</span>
        {open ? <ChevronDown size={14} className="shrink-0 text-gray-400" /> : <ChevronRight size={14} className="shrink-0 text-gray-400" />}
      </button>
      {open && <div className="px-4 pb-3 text-sm text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/50 border-t border-gray-200 dark:border-gray-700 leading-relaxed">{a}</div>}
    </div>
  );
}

function SectionContent({ section }) {
  return (
    <div className="space-y-4">
      {section.content.map((block, bi) => (
        <div key={bi}>
          {block.type === 'guide' && (
            <div className="bg-white dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700/50 rounded-xl p-5">
              <h3 className="text-sm font-bold text-gray-800 dark:text-gray-100 mb-3">{block.title}</h3>
              <ol className="space-y-2">
                {block.steps.map((step, si) => (
                  <li key={si} className="flex gap-3 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 text-[10px] font-bold flex items-center justify-center mt-0.5">{si + 1}</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {block.type === 'tips' && (
            <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-800/30 rounded-xl p-4">
              <h3 className="text-xs font-bold text-amber-700 dark:text-amber-400 mb-2">💡 Tips</h3>
              <ul className="space-y-1.5">
                {block.items.map((tip, ti) => (
                  <li key={ti} className="flex gap-2 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                    <span className="text-amber-500 shrink-0 mt-0.5">•</span><span>{tip}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {block.type === 'shortcuts' && (
            <div className="bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-800/30 rounded-xl p-4">
              <h3 className="text-xs font-bold text-indigo-700 dark:text-indigo-400 mb-3">⚡ Keyboard Shortcuts</h3>
              <div className="space-y-2">
                {block.items.map((item, ki) => (
                  <div key={ki} className="flex items-center justify-between gap-4 text-sm">
                    <span className="text-gray-600 dark:text-gray-400">{item.action}</span>
                    <kbd className="shrink-0 px-2 py-0.5 rounded-md bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-mono text-xs border border-gray-200 dark:border-gray-600 shadow-sm">{item.key}</kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
          {block.type === 'faq' && (
            <div className="space-y-2">
              {block.items.map((item, qi) => <FaqItem key={qi} q={item.q} a={item.a} />)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Main Manual Page ─────────────────────────────────────────────────────────
export default function Manual() {
  const { user } = useAuth();
  const { brand } = useBrand();
  const [query, setQuery] = useState('');
  const [expandedSection, setExpandedSection] = useState(null);

  const role = String(user?.role || '').toLowerCase();
  const isAdmin = role === 'admin';
  const isParticle = brand?.id === 'particle' || brand?.name?.toLowerCase().includes('particle');
  const isAccounting = role === 'accounting';
  const isGrowth = role === 'growth';
  const isCreativeTeam = role === 'creative';
  const isBrandPartner = role === 'brand';

  const visibleCategories = useMemo(() => {
    return CATEGORIES
      .filter(cat => {
        // Growth team: their own section only; admins see it too (to know what the team reads)
        if (isGrowth) return !!cat.growthOnly;
        if (isCreativeTeam) return !!cat.creativeOnly;   // the Creative team: their own section (25 Nov 2026)
        if (isBrandPartner) return !!cat.brandOnly;      // brand partners: their own section (2 Dec 2026)
        if (cat.brandOnly && !isAdmin) return false;
        if (cat.creativeOnly && !isAdmin) return false;
        if (cat.growthOnly && !isAdmin) return false;
        if (cat.adminOnly && !isAdmin) return false;
        if (cat.hideFor?.includes('accounting') && isAccounting) return false;
        return true;
      })
      .map(cat => ({
        ...cat,
        sections: cat.sections.filter(sec => !sec.particleOnly || isParticle),
      }))
      .filter(cat => cat.sections.length > 0);
  }, [isAdmin, isParticle, isAccounting, isGrowth, isCreativeTeam, isBrandPartner]);

  const filteredCategories = useMemo(() => {
    if (!query.trim()) return visibleCategories;
    const q = query.toLowerCase();
    return visibleCategories
      .map(cat => ({
        ...cat,
        sections: cat.sections.filter(sec =>
          sec.label.toLowerCase().includes(q) ||
          sec.summary.toLowerCase().includes(q) ||
          sec.keywords.some(k => k.includes(q)) ||
          sec.content.some(c =>
            c.title?.toLowerCase().includes(q) ||
            c.steps?.some(s => s.toLowerCase().includes(q)) ||
            c.items?.some(item => ((item.q || item.action || item.key || item) + '').toLowerCase().includes(q))
          )
        ),
      }))
      .filter(cat => cat.sections.length > 0);
  }, [query, visibleCategories]);

  const totalSections = visibleCategories.reduce((sum, c) => sum + c.sections.length, 0);

  return (
    <div className="flex flex-col h-full" style={{ minHeight: 0 }}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
        <div className="flex items-center gap-2.5">
          <BookOpen size={20} style={{ color: 'var(--brand-primary)' }} />
          <h1 className="text-lg font-black" style={{ color: 'var(--brand-primary)' }}>CP Panel Manual</h1>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700 text-gray-500">v2.1</span>
        </div>
        <div className="relative w-full sm:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="text" placeholder="Search docs..." value={query}
            onChange={e => { setQuery(e.target.value); setExpandedSection(null); }}
            className="brand-input pl-9 pr-8 py-1.5 text-sm w-full" style={{ paddingLeft: 34 }} />
          {query && <button onClick={() => { setQuery(''); setExpandedSection(null); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 py-6 space-y-8">
          {!query && !expandedSection && (
            <div className="text-center py-2">
              <p className="text-sm text-gray-400 dark:text-gray-500">{totalSections} topics across {filteredCategories.length} categories</p>
            </div>
          )}

          {expandedSection && (() => {
            const sec = visibleCategories.flatMap(c => c.sections).find(s => s.id === expandedSection);
            if (!sec) return null;
            return (
              <div>
                <button onClick={() => setExpandedSection(null)} className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 mb-4">← Back to all topics</button>
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-2xl">{sec.icon}</span>
                  <h2 className="text-xl font-black text-gray-900 dark:text-gray-100">{sec.label}</h2>
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">{sec.summary}</p>
                <SectionContent section={sec} />
              </div>
            );
          })()}

          {!expandedSection && filteredCategories.map(cat => (
            <div key={cat.id}>
              <div className="flex items-center gap-3 mb-3">
                <div className={`w-1 h-5 rounded-full bg-gradient-to-b ${cat.color}`} />
                <h2 className="text-sm font-black uppercase tracking-wider text-gray-400 dark:text-gray-500">{cat.label}</h2>
                {cat.adminOnly && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400">Admin Only</span>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {cat.sections.map(sec => (
                  <button key={sec.id} onClick={() => setExpandedSection(sec.id)}
                    className="group text-left bg-white dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700/50 rounded-xl p-4 hover:border-gray-300 dark:hover:border-gray-600 hover:shadow-md transition-all">
                    <div className="flex items-start gap-3">
                      <span className="text-xl leading-none mt-0.5">{sec.icon}</span>
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-bold text-gray-800 dark:text-gray-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">{sec.label}</h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 line-clamp-2 leading-relaxed">{sec.summary}</p>
                        {sec.particleOnly && <span className="inline-block text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 mt-2">Particle Only</span>}
                      </div>
                      <ChevronRight size={14} className="shrink-0 text-gray-300 group-hover:text-gray-500 transition-colors mt-1" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}

          {!expandedSection && filteredCategories.length === 0 && (
            <div className="text-center py-16">
              <Search size={32} className="mx-auto mb-3 text-gray-200" />
              <p className="text-sm text-gray-400">No topics match "{query}"</p>
              <button onClick={() => setQuery('')} className="text-xs text-indigo-500 hover:text-indigo-600 mt-2">Clear search</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
