# Memento: how it works

This is the technical story of Memento. It covers every feature Memento adds on top of
[Immich](https://immich.app): what it does, which part runs where, the logic, and how each number
was chosen. It stays at the level of design. It does not point at code.

**How to read the numbers.** Each feature has a small table of the numbers that matter. The last
column says where a number came from:

- **Measured:** a test or a count on real data, with what was compared.
- **Compared:** several options were tried side by side and one was picked.
- **Judgment:** a sensible choice that was not tested.
- **Estimate:** worked out on paper or extrapolated from a smaller test. It may be off.

**The test library.** Most measurements come from one real library of about 19,600 photos and
videos, with about 1,050 phone videos in it (half are under 17 seconds, nine in ten under a
minute). It is small, so a number from it is a good first guide, not a law.

## Contents

1. [The big picture](#1-the-big-picture)
2. [AI Edit with Gemini](#2-ai-edit-with-gemini)
3. [AI tools: presets and brushing an area](#3-ai-tools-presets-and-brushing-an-area)
4. [Adjust: sliders, filters, Auto, Perspective, Markup](#4-adjust)
5. [Reduce noise for videos](#5-reduce-noise-for-videos)
6. [Live albums](#6-live-albums)
7. [Ask Photos](#7-ask-photos)
8. [Captions](#8-captions)
9. [Themed memories](#9-themed-memories)
10. [Weekly creations](#10-weekly-creations)
11. [Storage saver](#11-storage-saver)
12. [Admin, switches and the apps](#12-admin-switches-and-the-apps)
13. [Backups and restore](#13-backups-and-restore)
14. [Releases and testing](#14-releases-and-testing)

---

## 1. The big picture

### The idea

Immich is a good photo server, and Memento keeps all of it. Memento adds features on top without
changing Immich's server program. The rule behind every choice is:

- **Immich's own server stays as Immich ships it.** New features are either a setting, a separate
  service, or a patch to Immich's website and Android app. Upgrading Immich then stays a
  manageable job.
- **Every feature has an off switch.** Off pauses a feature. It never deletes anything.
- **New screens look like Immich's own.** They are built from Immich's own components and checked
  against its look.
- **Nothing reaches a live server without a preview and an explicit go.**

### The pieces

```
  phone app / browser
          |  HTTPS
          v
        Caddy  (HTTPS certificates, routes by address)
          |-----------------------------+---------------------------+
          v                             v                           |
   Immich server  <---- Immich's        Memento service             |
   (photos, faces,       own API,       (small Node service,        |
    timeline, smart      as the         TypeScript, SQLite)         |
    search, Postgres)    signed-in      |        |        |        |
                         person         v        v        v        |
                                   Gemini   question   creations    |
                                   (AI      reader     container    |
                                   edits)   (Python)   (renders)    |
                                                                    |
   captions: model (llama.cpp) - 00:30 to 07:00, and hourly by day when quiet -+
   nightly: backup to S3 Glacier Deep Archive, encrypted -- 04:00
```

| Piece | What it is | Why it is separate |
| --- | --- | --- |
| **Immich** | Stores photos, finds faces, builds the timeline, does the smart (CLIP-style) search. Version 4.0.0, with Postgres 19. | It is the base. Left as shipped. |
| **Memento service** | A small Node.js service in TypeScript with an SQLite database and no outside packages. It holds the logic of every Memento feature. | New features live here, so Immich's server is never edited. |
| **Question reader** | A small Python container that labels each word of an Ask question. | A trained model has its own runtime and memory. It has no internet access. |
| **Creations container** | Makes collages, videos, animations and cinematic photos, and cleans video sound. It has no network at all. | It handles files that came from outside (photos and videos), so it is locked down. |
| **Caption model** | llama.cpp running a small vision model. It starts each night and is removed after. | It is heavy for a 12 GB machine, so it only exists at night. |
| **Website and Android app** | Immich's own, patched, and renamed Memento. | They are where people press the buttons. |
| **iPhone app** | The same Flutter app, built from source with Swift plugins for the parts that need the phone's own libraries. | Apple's rules: no free download. |

### How the service knows who you are

The Memento service has no logins of its own. It reads your Immich login from the request (the
website's cookie, or the app's token), asks Immich who that is, and caches the answer for a
minute. Photos are fetched with your own login, so Immich decides what you may touch. Share-link
logins are refused.

Work that runs when nobody is logged in (live albums, memories, creations) needs a key. Each
person gets their own limited Immich key, made the first time they turn the feature on:

- it can only do what that feature needs (read photos and albums, add to albums, make memories,
  upload creations); it cannot change, download or delete existing photos;
- it is stored encrypted, with a secret kept outside the database, so a copy of the database
  does not leak it;
- it is tied to its owner and deleted when the feature is turned off.

Settings can only be changed by an admin who is logged in through the website or app. An API key
(a password for scripts) can never change them. The service sends no cross-site headers and
accepts only JSON for changes, so another website cannot use your login against it.

Immich sends its own security headers (helmet), including a content security policy: the website
loads from its own address, plus `data:` and `blob:` pictures and workers, and a few of Immich's
own outside addresses (the map, Google Cast, the licence check). Memento's pages fit inside it:
`/extras` is the same address, and Adjust draws with WebGL from pictures it already has. Memento
uses Immich's default policy, unchanged.

### One server, and what it can afford

Everything runs on one small server: Oracle Cloud's free ARM server (2 processors, 12 GB of
memory, 200 GB disk), running Ubuntu with Docker. Nothing else fits in the free allowance, so every
job has to be polite.

| Limit | Value | How it was set |
| --- | --- | --- |
| Memento service memory | 1 GB | Judgment, then confirmed: 10 people at once peaked at about 113 MB (measured, load test). |
| Question reader memory | 768 MB cap, about 320 MB used | Measured on the server. |
| Creations container | 1 GB, 1.5 processors, one job at a time | Measured: the biggest recap peaked at 493 MB at these limits. |
| Caption model | 3 GB cap, lowest processor priority | Measured: 2.0 GB loaded, 2.2 GB at peak. |
| Nudity scan | 1.5 GB cap, 1 processor, lowest priority, no network; 20 minutes in a day run, 2 hours a night | Judgment: the trial scanned whole libraries at the same memory and processor caps. |
| Free memory at night | about 8–9.5 GB | Measured. |

Heavy jobs follow a timetable so they never fight for the two processors:

| Time (server time zone) | What runs |
| --- | --- |
| Always | Live-album checks every 5 minutes. AI edits as people ask. |
| 00:30 to 07:00 | **Quiet hours.** Night captions run. No render (collage, video, animation, cinematic, noise reduction) starts, and none starts if it could not finish before 00:30. |
| 02:00 | Immich's own database copy. |
| 04:00 | The backup to Deep Archive. |
| 07:05 | The day's themed memories, one person at a time. On Sundays, each person's weekly creations are queued. Renders wait until this run is done. |
| Each hour, 08:00 to 23:00 | Day captions, only when the server is quiet, for up to 50 minutes. They stop when a render starts. |
| Each hour, at 5 past | With "Keep nudity out of memories" on: kept-out photos are taken out of Immich's new memories (section 9). |

### The database

Memento's own data (live-album rules, feature switches, AI edit log, captions, memory records,
creation queue, backup choices) is one SQLite file. Its tables are built by numbered steps that
run once at start, so an old database is brought up to date safely.

### Hosting and what it costs

The server, the DNS record and the backup bucket can all be made by Terraform. Ansible sets up the
server: Docker, Caddy with free HTTPS certificates, Immich, Memento's containers, the timers and
the backups. One command (`./memento prod ...`) drives it, and a person can run their own server
from a fresh clone of the repo plus one settings file.

| Item | Cost | How it was set |
| --- | --- | --- |
| Server | $0 (inside Oracle's Always Free allowance) | Measured: the account's bill stayed at zero. |
| Backups | about $0.10 a month for about 73 GB | Measured from the cloud bill, see section 13. |
| AI Edit | about $0.05 per 2K edit, $0.11 per 4K edit | Measured on real edits, see section 2. |
| Everything else | $0 | Runs on the server. |

For one-off heavy jobs, a rented 64-core ARM server was used for about a day, with no public
address and no secrets on it. It re-indexed search for 19,532 photos in about 9 minutes and
captioned all of them in about 17 hours. It was deleted afterwards.

### Feature switches

Admins switch features on and off in Immich's own Administration page, in a "Memento Features"
section built from Immich's setting components so it looks native. The service stores the
switches (Immich refuses settings it does not know) and enforces them in two places: the apps hide
the buttons, and the service refuses the request. Older apps therefore cannot get around a switch.

| Section | Switch | Default |
| --- | --- | --- |
| Gemini AI Edits | Enable Gemini AI edits | on |
| | Enable AI tools: presets and highlighting | on |
| | Allow full quality (4K) | on |
| | AI edits per person per day | 10 in the setup guide (the service's own default is 20) |
| | AI edits per month, everyone together | 75 in the setup guide (the service's own default is 150) |
| Live Albums | Enable live albums | on |
| Ask Photos | Enable Ask Photos | on |
| | Read questions with the trained model | on |
| | Understand places | on |
| Memories | Make themed memories | on |
| | More memory themes | **off** |
| | People and calendar memories | **off** |
| | Make collages, recap videos, animations and cinematic photos | on |
| | Keep nudity out of memories | **off** |
| Captions | Caption new photos at night | on |
| Editing | Enable Adjust | on |
| Videos | Reduce noise for videos | on |
| Backup | Enable Storage saver | **off** |

Each person also chooses, in their own settings, whether to turn on themed memories (which makes
their key) and whether creations are made for them (on by default).

---

## 2. AI Edit with Gemini

### What it does

You describe a change ("remove the people in the background") and Google's Gemini image model
makes the edit. You see the result, then save or discard it. A saved edit is a new photo stacked
on the original. The original is never changed. It is on the website and in the Android and
iPhone apps.

### Where it runs

The app sends only the photo's ID and your words. The Memento service downloads the photo from
Immich with your own login, sends it and the instruction to Gemini, keeps the result on disk for
an hour, and, if you save, uploads it to Immich with the original's date, time zone and place and
stacks it on top. The Gemini key lives only on the server.

What Google gets is the photo and the instruction. It does not get your login, name or location.
Requests are marked as not to be stored, and use the paid tier because the free tier may train on
your data.

### The logic

- **Which copy is sent.** The original, with Immich's own crop applied, when Gemini can read it
  and it is under 14 MB. RAW and huge files go as Immich's full-size preview.
- **How the photo travels.** No whole photo is ever held in memory, in either direction.
  - The original is fetched from Immich into a temporary file.
  - The request to Gemini is built while it is sent. The photo file is read a small piece at a
    time, and each piece is turned into base64 (the text form Gemini takes images in) on its way
    out. An area edit sends its second image, the marked copy, the same way.
  - Gemini's reply is read as it arrives. The image data inside it is decoded straight to a
    file, a piece at a time. Only the small rest of the reply (its status and any text) is kept.
  - If you save, the result is uploaded to Immich from that file, as a stacked copy.

  So 64 edits at once peak at about 320 MB inside the service's 1 GB cap (measured).
- **Which size comes back.** Gemini's price depends on the size of the picture it returns, not on
  the photo you send. The size is chosen automatically: photos over about 5 megapixels (measured
  after any crop) get 4K, smaller ones get 2K. An admin can switch 4K off.
- **A cropped photo is priced by its cropped size.** A 12 MP photo cropped to 4 MP is sent as 4 MP,
  so it gets 2K.
- **Edit more.** You can edit a result again before saving, at the same size.
- **Very large photos are refused** before anything is sent or counted: over 100 megapixels or
  over 12,000 pixels on the long side.

### How cost is controlled

| Control | What it does |
| --- | --- |
| Automatic size | Pays for 4K only when the photo is big enough to use it. |
| Cropped size | Prices what is really sent. |
| Up to 3 presets in one edit | Three fixes cost one edit, not three. |
| Daily limit per person | Checked before Gemini is called. An admin can set a different limit for one person. |
| Monthly limit for everyone | Caps the bill. |
| Failed edits | Not counted. |
| Prepaid balance | The hard cap: Google stops when it runs out. |
| Edits at once | At most 64 run at once and 192 may wait up to 3 minutes, first come, first served. This protects the server, not the bill. |

| Number | Value | How it was set |
| --- | --- | --- |
| Price per edit | about $0.034 (1K), $0.050 (2K), $0.113 (4K) | Measured on real edits. Reading the photo itself is about $0.002. |
| 4K threshold | over about 5.25 MP | Judgment: clearly bigger than a 2K result (about 4.2 MP) plus a quarter. |
| Limits | 10 a day per person, 75 a month in all | Judgment. |
| Edits at once | 64 | Measured with a stand-in for Gemini: 16 at once peak at about 180–260 MB, 64 at about 250–310 MB, 96 asked (64 at Google) at about 270–320 MB; each extra edit adds about 2–3 MB. |
| Unsaved results kept | 1 hour | Judgment. |

### The model comparison

Three of the project's photos and the same six prompts (better sky, enhance, portrait light,
watercolour, sketch and one more) were sent through Gemini, FLUX.1 Kontext [dev] and Qwen-Image,
using each one's free web demo, and the results were put side by side.

| Model | Result |
| --- | --- |
| Gemini | Best, with Qwen. About 25 seconds an edit. |
| Qwen-Image | About level with Gemini. About 40% cheaper per 2K edit, but no 4K, slower (about 80 seconds in the test), and a second company would see the photos. |
| FLUX.1 Kontext | Weaker. A flat, plain sky. |
| OpenAI's image models | Not cheaper at photo quality (roughly three to five times Gemini's 2K price at high quality). They also return fixed shapes and redraw more, which breaks pasting back a brushed area. |

Gemini is the model Memento uses.

---

## 3. AI tools: presets and brushing an area

### What it does

- **Presets.** One-tap saved instructions: Enhance, Unblur, Portrait light, Better sky, Erase,
  Remove reflections, Remove glare, Move, Auto frame (reframe), and three styles (Watercolour,
  Sketch, Painting). Gemini has no built-in presets, so these are Memento's own wording sent to the
  same model, at the same price as any edit.
- **Pick several, then Generate.** Tapping a preset only selects it. Up to three can be combined
  with your own words, and the app joins them into one instruction. Fixes can be combined, at most
  one style, and Move is always alone because it needs a highlight and a "move it to" phrase.
  Three presets in one edit cost one edit.
- **Highlight.** You brush over part of the photo and say what to change. Only the brushed area
  of the result is pasted back onto your original.

### Pasting back only the area: the test

Gemini has no "only edit here" setting. Google's own documentation describes area edits only as
"describe the area in words". So the question was how well the rest of the photo survives.

Test: 5 edits on two photos, about $0.26 in all, each taking 21 to 27 seconds. The area was marked
with the photo plus a copy with the area tinted red, on removing a person, removing a parked car
and recolouring a car.

| Finding | Number |
| --- | --- |
| Positions and overall colours stay put | no shift beyond 1 pixel |
| Fine detail outside the marked area is redrawn | at full size, 15% to 25% of pixels differ by more than 25 levels (out of 255). Shrunk 4 times, 3% to 5%. Shrunk 8 times, about 0%. Faces are redrawn too. |
| Pasting back only the marked area, with a soft edge | the rest stayed pixel-for-pixel original; the joins were not visible at full size |

So the design: the app makes a red-tinted copy of the photo, the service sends the photo, the tinted
copy and "change only the highlighted area", and the app pastes only that area of the result onto
the original at full size.

Gemini's result comes back a few pixels off the original's size and position, which breaks
straight lines at the pasted edge. So both apps first line the result up with the original on the
part that should not have changed. If it cannot be lined up closely enough, nothing is pasted, and
the person can keep the paid whole result instead ("Use the whole result").

Move, the styles and Auto frame always use the whole result, because they change the whole
photo or move something outside the brushed area, so there is nothing to paste back into.

| Number | Value | How it was set |
| --- | --- | --- |
| Most presets in one edit | 3 | Judgment. |
| Typed words | up to 500 characters; 1,500 in all | Judgment. |
| Mark sent | long side 1,536 px, tint 50% red | Judgment, from the test. |
| Result accepted for pasting | up to 10% short on a side, never larger, same shape within 1% | Judgment, from one real paid edit that came back slightly off size. |

---

## 4. Adjust

### What it does

A free, on-device editor inside Immich's own editor, as three tabs next to Crop: Adjust, Filters,
Straighten, plus Markup. Nothing is sent to any AI.

- **Adjust:** nine sliders (exposure, brightness, contrast, highlights, shadows, saturation,
  warmth, tint, vignette), and **Auto**.
- **Filters:** 12 filters of our own, each with a strength slider.
- **Straighten:** any angle up to 45 degrees, with an automatic crop so no empty corners show, and
  **Perspective**: drag the four corners of a building onto its edges to straighten leaning lines.
- **Markup:** a pen, a see-through highlighter, movable and resizable text, arrows, boxes and
  circles.

Every save is a full-size copy with the original's date, time zone and place, stacked on top of
the original (the same save path as AI Edit). A PNG stays a PNG, and anything else is saved as a
high-quality JPEG.

### How it is built

- **One shader, one set of settings.** The colour maths is a single small filter program (a
  fragment shader) that runs on the graphics chip. The website runs it with WebGL. The Android
  app runs the same file through Flutter. Big photos are processed in tiles. The filter list,
  the Auto settings and the tool list are single files that both apps read, so a setting looks
  the same on the phone and in the browser.
- **Parity tests.** A test renders pictures through both apps' code and checks the pixels agree
  to within 2 out of 255.
- **Look.** Built from Immich's own editor layout and components. It needed two small edits to
  Immich's own files per app, which keeps upgrades easy. Pixel motion photos hide Immich's Edit
  button, so Memento adds one that looks the same.
- **Auto** looks at a sample of about 65,000 pixels: a brightness histogram, how many pixels are
  clipped to black or white, and the average colour of nearly grey pixels. It then sets
  exposure, brightness, contrast, highlights, shadows, saturation and warmth, each inside a small
  limit. You can push any slider further afterwards.
- **Perspective** keeps everything inside the four corners you placed. The copy keeps the photo's
  own shape whenever it can hold everything you marked.
- **Saving** streams the upload to disk instead of holding it in memory, with up to 20 saves at
  once and 50 waiting. A 100 MB limit applies. Copies lose an Ultra HDR photo's extra brightness
  layer. Photos in the Locked folder cannot be edited this way, because the copy would land in
  the normal timeline. A copy that was deleted and is made again is restored from the trash.

| Number | Value | How it was set |
| --- | --- | --- |
| Colour match across apps | within 2 of 255 | Measured: the parity test. |
| 50-megapixel photo with straighten | saved in 2.4 s | Measured on a test run. |
| Auto contrast limit | 0.12 (on a scale of -1 to 1) | Judgment. |
| Auto warmth limit | 0.08, and only for a real colour cast | Measured: on 16 test photos the average warmth change fell from 0.13 to 0.04, so sunsets are not cooled. |
| Perspective with a tilt | keeps about 93% at 2 degrees | Judgment: as much as fits, centred. |

---

## 5. Reduce noise for videos

### What it does

A "Reduce noise" button next to AI Edit in the video viewer, on the website and in the apps. It
cleans up the sound of your own video (wind, traffic, hum, a noisy room) and saves a copy of the
video with the cleaned sound, stacked on the original. The picture is not touched.

### How it works

- **The model.** DeepFilterNet 3, a small open speech-enhancement model, run by its own command
  line tool in the creations container. It runs faster than real time on processors, nothing
  leaves the server, and it costs nothing. The tool's file is checked against a published
  checksum when the container is built.
- **The picture is copied as it is.** Every packet and time stamp is the same, with the same
  rotation, date and place. Only the sound changes. The copy keeps the original's kind of file
  (MP4, MOV, MKV, WebM or 3GP; WebM copies use Opus sound because WebM cannot hold AAC).
- **Long sound is cleaned in 2-minute pieces.** Cleaning a 10-minute track in one go used about
  750 MB of the container's 1 GB. In pieces it uses about 250 MB. Each piece starts 2 seconds early
  so the model has settled, and the pieces are joined with a 50 millisecond crossfade. At each join
  the result matches a one-piece run as closely as anywhere else, with no click.
- **A gap in the sound's time stamps is filled with silence**, so everything after it does not play
  early. Tested with a video that has a 2-second gap: the sound stays within 1 millisecond.
- **It has a line.** One video is cleaned at a time for everyone, with 3 more waiting. Videos go
  first: while someone's video waits or is being cleaned, no new collage or recap starts (one
  already running finishes first). Nobody waits for creations, but someone does wait for their video.
- **It does not run at night.** Between 00:30 and 07:00 it refuses, with a message to try after
  07:00.
- **Limits.** Videos up to 10 minutes and 2 GB. It keeps the picture and the first sound track only.
  A second sound track, subtitles and data tracks are not copied. Surround sound becomes stereo.
  The sound file is capped a little over 10 minutes and counted.
- **The upload streams from disk.** A 2 GB video peaks at about 190 MB in the service.

| Number | Value | How it was set |
| --- | --- | --- |
| Speed on a test Mac at the container's limits | a 10-minute video in about 50 s (about 5 s per minute of video) | Measured. |
| Speed on the real server | an 8 s clip in 3 s; a 34 s clip (126 MB) in 15 s, about half the clip's length | Measured. A 10-minute video should take about 4 to 5 minutes (estimate). |
| Memory | about 250 MB in the container | Measured. |
| Noise on its own | 14 to 29 dB quieter | Measured on test videos with speech over noise. |
| Speech | within 0.3 dB of before | Measured. |
| Sound in step with picture | within 1 ms | Measured. |
| Limits (10 minutes, 2 GB, 1 + 3 in line) | as written | Judgment. |

---

## 6. Live albums

### What it does

An album that fills itself with photos of chosen people. You choose people and a rule: **any** of
them (a "Family" album) or **all** of them in the same photo (an "Us" album). You can leave people
out and set a start date. It is on its own Live albums page in the website and the Android app.

### How it works

- **Every 5 minutes** the service sends Immich one combined search per album: these people's photos
  that are not in the album yet. It adds the results.
- **It only ever adds.** It remembers every photo it has considered. A photo you take out stays
  out. Stopping a live album deletes nothing.
- **Your own albums and your own people only.** Each user's live albums run with a key of their
  own, which can read photos and albums and add photos to albums, and nothing else.
- **New photos join in 5 to 15 minutes**, most of that being face recognition. Old photos join when
  a face is named or fixed later.
- **Memento's own creations are not added**, so collages do not fill people's albums.

| Number | Value | How it was set |
| --- | --- | --- |
| Check every | 5 minutes | Judgment. |
| People per album | up to 20 | Judgment. |
| Live albums per person | up to 20 | Judgment. |
| Photos added per batch | up to 1,000 | Judgment. |

The limit: it only works for named people, and a wrong face match puts a wrong photo in. A setup
mistake would add wrong photos, never remove any.

---

## 7. Ask Photos

### What it does

An extra "Ask" search mode (the normal search stays the default). You type a question in plain
English or Hinglish ("Mom and me at the beach last December", "last time in Goa") and get photos
in Immich's normal grid. A small line above the grid shows how the question was understood:
people, dates, place, videos, favourites and the words searched. There are no written answers,
only photos. Nothing leaves the server, and the question is not logged.

### The shape of a search

1. **The reader labels the question.** A trained model gives each word one label: a person, a
   date, newest, oldest, video, favourite, a place, a search word, or nothing.
2. **Our code turns labels into filters.** Dates become calendar dates in the asker's own time
   zone ("last December", and Hindi time words like "pichle saal"). Person phrases are matched to
   the names on the asker's own People page, with relation nicknames (a face named "Mom" also
   answers to "mummy" or "amma"). "Me" is the face named "me", else the one named like the account.
   A place is looked up in the asker's own places.
3. **Two searches run.**
   - Immich's own smart search, with the people, dates, kind and place as filters (it looks at
     pixels, using SigLIP 2).
   - A search of Memento's captions for the remaining words (section 8).
4. **The lists are merged** by reciprocal rank fusion (a standard way to blend two ranked lists),
   and every match goes back through Immich with the same filters, so deleted or hidden photos never
   appear.

### The reader, and how it was tested

The reader is Google's MuRIL (a model trained on Indian languages and their Latin-letter
spellings, so Hinglish is home ground), fine-tuned to label each word. Its training data is made
up, never real photo questions: about 15,000 from templates (labels known by construction, then
made messy) plus questions written by an AI with labels inline, growing to about 26,000 across
four rounds. Public datasets of real sentences (Hinglish-TOP and MASSIVE) add real dates, people
and places, and Immich's own list of 229,000 place names feeds the place questions. No real
question from the library is used. Training stopped when 3,000 more questions of the same kind
and three random starts made no measurable difference (about 2 points up on one test, 1 to 2 down
on two others, inside the 4 points that luck alone moves a single run).

"Blind" sets are questions written by a separate writer and never used for training, heavy on
Hinglish, chat and typos.

| Test | Fully right |
| --- | --- |
| Blind set 1 (150 questions) | 72% |
| A blind set written for a different user, Hinglish | about 73% |
| Questions nobody tuned for, across sets | 63% to 80% |
| 1,554 real sentences from public datasets (held back) | 85% right for people, dates and places |
| Short clean English photo queries (PhotoBench, test only, never used for training) | 92.5% (the misses are mostly unfamiliar place names) |

The reader is trimmed and stored in 8 bits (about 120 to 210 MB). It agrees with the full model
on 92% to 96% of questions.

### Places

"Last time in Goa" needs a place label. The model is taught a place label: not any place name,
but where the photo was taken. It learns from the words around a name, as it does for people, so
it does not need every place in the world.

It was tested on 350 blind questions, including look-alikes that are not places (a phrase that
uses a city's name as an adjective, a landmark with a country in its name such as "India Gate", a
person whose name is also a place name, "baby's first bath"). It made up a place in **4%** of the
look-alikes, and got 88.5% of places it had never seen right. Weak spot: unfamiliar places in
Hinglish (82%), because it treats an unsure name as a search word, so it is still searched, just
not "taken there first".

Then Immich's own data does the rest. Immich lists the countries, states and cities found in each
person's photos, knows each place's other names ("Bombay" for Mumbai), and its place search
forgives typos ("banglore"). So Ask looks the labelled phrase up in the asker's own places and
uses Immich's place filter. This works for any user with nothing to train. A place is "taken
there first, then everything else that matches", not a strict filter.

### "I" means you, sometimes

"I" is you when you are in the scene ("I was in", "Mom and I", "pics where I'm smiling") and not
when you are behind the camera or the question is about the library ("photos I took", "my photos
from 2019"). This comes from the training data, not a word list in code. On about 160 new
first-person questions, **96.9%** were right (measured). A known limit: "when did I last go to
Goa" shows only photos with the asker's face, not the scenery; "photos from Goa" still finds
everything.

### The caption search and ordering

- **Strict.** The words left after people, dates and kinds are removed, minus a fixed list of
  filler words ("the", "at", "photos", "took", Hindi grammar words and so on), must all be in the
  caption, in any order, with plural and singular counting the same. Meaning matches ("kids" finds
  children) come from Immich's AI search, not from a synonym list.
- **Only the asker's own captions** are searched.
- **Order.** Best match first by default. "The last time", "latest" and "recently" sort newest
  first; "the first time" and "earliest" sort oldest first. Only the confident matches are sorted by
  date (every photo whose caption has every word, up to 10,000; or, if none, the AI search's best
  50).
- **If the reader is slow or down**, the question goes to Immich's search as typed, without
  filters, with a note saying so. Ask waits at most 1.5 seconds for the reader or for the place list.

| Number | Value | How it was set |
| --- | --- | --- |
| Smart search results kept | 250 | Immich's own limit for a search. |
| Caption matches kept | 200 (10,000 when sorting by date) | Judgment. |
| Question length | 300 characters | Judgment. |
| Speed | 0.2 to 0.6 s a question from a laptop to the real server | Measured. Immich's search model stays loaded (it is loaded when Immich starts and never unloaded), so there is no slower first question. Almost all of it is Immich's AI search. The caption search takes under a millisecond. |
| Reader speed | 18 to 30 ms a question; 8 at once 93 ms typical, 1.1 s at worst | Measured on the server. |
| Reader memory | about 320 MB | Measured. |
| Place list kept | 10 minutes per person | Judgment. |
| Search model | SigLIP 2 base | Compared: Immich's published English recall is 84.9%, against 69.9% for its default model. About 2.6 times the compute; weak in Hindi (27.9%). |
| Search re-index | 19,532 photos in about 9 minutes | Measured on a rented 64-core server. |

The reader's model is published on Hugging Face, so a fresh install downloads the exact version
and checks its fingerprint. It runs in its own container on a private network with no way to the
internet (checked: it cannot even look up a web address).

---

## 8. Captions

### What it does

A small open vision model writes one sentence about each photo (at most 35 words) and picks up to
three tags from a fixed list of 33 (Food, Drink, Document, Receipt, Screenshot, Selfie, Group
photo, Pet, Beach, Mountains, Night, City, Party and so on). Videos are captioned from their
preview picture. Captions feed Ask Photos (exact words that the search model misses, like brand
names and documents) and topic memories (section 9).

### The model, and how it was chosen

Qwen3.5 2B (Apache-2.0 licence), run by llama.cpp, with each image capped at about 400 tokens and
"thinking" off. The image part of the model is used in F16 format (the BF16 version ran at half the speed on these Arm processors).

How it was chosen: 12 random photos, 3 models, 2 prompts, run on a laptop and compared by eye.

| Finding | Result |
| --- | --- |
| Qwen3.5 2B and 4B | Both accurate. They read text on shirts, banners and signs, including other scripts. The 4B was a little more specific and twice as slow. |
| Google's Gemma 4 E2B | Made things up (people and objects that were not there). |
| Tags | At most 3, with "most photos need one or two". Models given up to 5 always used all 5, mostly wrongly. |

The model files are pinned to the exact ones that captioned the first library, so old and new
captions match.

### Where captions are stored

Only in Memento's own database, with its own full-text index.

Each caption stores its photo's owner, so searches only return your own photos. Trashed photos
keep their captions until the trash is emptied, so a restore keeps them. Locked Folder photos keep
theirs, and are never shown in Ask. Captions of photos gone for good are removed each night, unless
that would remove more than 2% of all captions (and more than 50), in which case nothing is
removed and it is logged.

### The night and day runs

New photos are captioned on the main server between 00:30 and 07:00, with the same model and the
same instructions as the first run. By day, the same run starts each hour from 08:00 to 23:00 if
the server is quiet (load under 1.0), for up to 50 minutes, and stops as soon as a collage, recap,
animation, cinematic photo or noise reduction starts. If every photo has a caption, the model is
never loaded.

- **Order.** Newest uploads first. Each caption is saved straight away, so Ask finds it the next
  morning. A photo the model cannot read goes to the back of the line and is tried again on later
  nights; after 3 failed nights it is left alone. Only a model that stops answering ends the night.
- **Safeguards.** Lowest processor priority, so Immich, Ask and the 04:00 backup always go first.
  A 3 GB memory cap, so if anything goes wrong only the caption model stops. llama.cpp's prompt
  cache is off. The model container is removed however the job ends, so it is only in memory
  while it captions.
- **Skipped.** Trashed, hidden and Locked Folder photos, and Memento's own creations.

| Number | Value | How it was set |
| --- | --- | --- |
| Photos judged by eye | 12, with 3 models and 2 prompts | Compared. |
| Tokens per photo | about 600 (400 image, 200 instructions) | Measured. Reading takes about 90% of the time. |
| Memory per model copy | 2.0 GB loaded, 2.2 GB at peak, with the prompt cache off | Measured. llama.cpp's default cache grew each copy to 10.8 GB, and it was never reused (1,630 photos, 0 hits). |
| Speed on 64 cores | about 1,170 photos an hour (8 copies of 8 threads) | Measured. 4 copies of 16 threads gave the same speed. |
| The first library | 19,532 photos in about 17 hours, no failures | Measured. |
| Speed on the 2-processor server | about 35 to 40 photos an hour, about 240 a night | Estimate, extrapolated from the 64-core run. |
| Time to caption 20,000 photos on the server at night only | about 3 months | Estimate. |

### Captioning a whole library once (setup guide, step 12)

A new library of 20,000 photos would take about three months of nights. So the setup guide
(docs/setup-prod.md, step 12) has an optional, recommended step: rent a big machine for a day.

- **What matters is many processor cores, not a graphics card.** The run used 64 Arm cores: 8
  copies of the model, 8 threads each, one photo at a time each. Each copy needs about 2.5 GB.
- **The model copies must be reachable only from the Memento server**, over the provider's private
  network or an SSH tunnel. Never open the model ports to the internet.
- **Steps.** List every photo and its preview from Immich's database. Time 64 photos first and
  divide the photo count by the speed. Run the full job in the background. It is safe to stop and
  restart, because it skips photos already done. Retry the failures. Import the results into
  Memento's database the way the night run saves them (with tags), then delete the machine.
---

## 9. Themed memories

### What it does

Immich only has "on this day" and birthday memories. Memento adds themed memories that appear in the
same memories strip, with a label where Immich says "3 years ago": "Spotlight: <name>", "Best of
October", "A trip, 2023", "Days to remember", "What's on the menu?".

### How they are shown

Each is a real Immich memory (the "on this day" type, so every app shows it). Immich memories have
no title field, so Memento keeps the label and the patched website and Android app swap it in.
Official apps show "N years ago", worked out from the first photo's age. Labels are at most 26
characters so they fit. Immich's memories only show photos that are in the timeline, which is why
creations (section 10) are saved into the library.

### The daily run

At 07:05, after the night captions are done so the newest photos have their tags, one person at a
time, each with their own key and only their own photos (a stack counts as its top photo). Each
person turns it on in their own settings. At most **two** new memories a day per person. If
nothing has enough good photos, nothing is made, with no filler. In order:

1. a **trip**;
2. **best of last month**;
3. a **big day**, as an event (below);
4. a **Spotlight**;
5. an **older big day**, weekly;
6. a **topic**, when the admin switch is on and one is due.

Each memory has a key like "trip:<first day>" recorded when it is made, so it is never made twice.
Memories show for 2 or 3 days.

### Spotlight

A named person with at least 50 photos. At most one a week. The same person again only after 120
days. Never near their birthday (from 10 days before to 3 days after), because Immich makes its own
birthday memory then. Someone who never had one goes first (most photos first), else whoever had
theirs longest ago. 15 photos.

### Best of last month

Made in the first three days of a month, if the previous month had at least 20 photos and videos.
20 photos.

### Trips

- **Home** is found, not set: the roughly 30 km square with the most days that have a photo with a
  location, over the past year (at least 10 such days).
- A **trip** is a run of days with photos 100 km or more from home, with gaps of at most one day. It
  is made once it is over (you are back near home, or two days have passed), if it has at least 12
  photos and videos, within a 30-day look-back. Up to 25 photos: 8 plus 4 per day.
- The place in the label is the city where at least 60% of the far-away photos were taken, else the
  state, else the country.
- It needs photos with camera locations. Only about 6% of the test library had one.

### Big days, as events

- **Busy day:** in the top **10%** of a person's days with photos (over about the last 13 months),
  and at least **30** photos and videos.
- **Active day:** more photos than **3 in 4** of that person's days, and more than 5.
- **Event:** a busy day plus the active days next to it, with at most **1 quiet day** in a row
  inside (two in a row end it), at most 14 days long. Quiet days never start or end an event. There
  are **no buffer days** around an event.
- **Recent big days** are made once the event has ended (2 whole quiet days after its last active
  day), and never overlap a trip or a big day made before. Labels: "A day in <place>", "Days in
  <place>", "A day to remember", "Days to remember". Photos: 12 for a day, plus 4 for each extra day,
  at most 25.
- **Older big days:** weekly, the whole event with the most photos, read from the whole library (only
  months with at least 30 photos are read), at least 2 months old, with no day within a week of its
  anniversary (Immich's own "years ago" covers those), and never overlapping one shown before.
- **How busy days are found.** Immich has no "busy day". Memento counts photos per day from Immich's
  timeline (counts per month, then each month's photos with their local date), through the person's
  own key, so only their timeline counts.

How the numbers were chosen:

| Number | Value | How it was set |
| --- | --- | --- |
| Busy-day cut-off | top 10% and at least 30 | **Measured, then chosen.** The days that the top 3%, top 5% and top 10% each add on the test library were sampled and looked at by hand. Going from top 5% to top 10% adds 64 days of 30 to 50 photos; going from top 3% to top 5% adds 36 days of 51 to 86 photos. Looking at those days by hand, top 3% and 5% gave too few events, and top 10% "captures more events properly". On the test library the 10% mark is 24 photos, so the 30-photo minimum decides. |
| Result of the cut-off | 137 busy days, about 90 older events | Measured on the test library's real daily counts. |
| Active day (3 in 4, more than 5) | the test library's mark is 13 photos | Judgment. |
| One quiet day allowed in an event | 1 | Judgment, from how trips look: it is rare for two days in a row of a trip to have nothing. |
| No buffer days | none | Judgment. |
| Event length | at most 14 days | Judgment. |
| Not near an anniversary | 7 days | Judgment. |
| Recent big day, look-back | 17 days | Judgment. |

### Topic memories (the "More memory themes" switch, off by default)

Memories made from what is in the photos, using the captions' tags, at least every 2 days.

- **Topics.** 15 topics in 5 groups: food (Food, Drink), pets (cats, dogs), scenery (sunsets, mountains,
  beaches, city lights, snow, flowers, nature), celebrations (birthdays, weddings, parties) and
  people (selfies, group photos). Cat and dog use the caption's words as well as the Pet tag.
  Each topic has a few titles that take turns ("Cuddles and purrs", "Cat naps").
- **The rotation.** A topic memory is due when no themed memory was made in the last day, so one appears at
  least every two days. Topics with enough tagged photos are offered, the group used longest ago
  first. A group rests 10 days and a topic 30 days after being shown, so "one scenery theme at a
  time". At most 3 topics are tried a morning and one is made. It ranks below the other themes, and the
  day's limit of two new memories still holds.
- **Photos.** The photo IDs come from the caption tags (never Document, Receipt, Ticket, Screenshot
  or Whiteboard), up to 300 of them, through the usual picker below.
- **Tag counts.** The tag counts on the test library showed which topics had enough photos:
  pets 1,731, food 939, beaches 1,278, mountains 941, parties 764, flowers 661, weddings 538,
  sunsets 400, birthdays 331, snow only 48 (thin).

| Number | Value | How it was set |
| --- | --- | --- |
| Photos needed to offer a topic | 24 tagged | Judgment. |
| Group rests, topic rests | 10 days, 30 days | Judgment. |
| Good photos needed to make one | at least 6; 15 shown | Judgment. |

### People and calendar memories (their own switch, off by default)

Seven more kinds of memory, none of which Immich makes. Immich's own "years ago" and birthday
memories are left to Immich: nothing here repeats them.

**People and moments** join the topics' every-2-days rotation. The rotation is due when no themed
memory was made the day before. The kind made longest ago is offered first (topics count as one
kind), a kind that has nothing ready is passed over, and at most one rotation memory is made a
morning.

| Memory | Title | Photos | Rules |
| --- | --- | --- | --- |
| Person over the years | "Didi in December" | A named person in this calendar month in earlier years, about the same number from each year | Photos in 3 or more earlier years and at least 8 of them. The same person at most every 120 days, not within 7 days of their birthday (Immich's birthday memory), not someone who had a Spotlight in the last 30 days. |
| Then and now | "Mom, then and now" | 4 good photos from the earliest year and 4 from the latest year that each have at least 3 good photos of the person (looked for in their first 5 and last 3 years with photos), each with the person and at most 2 other named people | At least 5 years apart. Each person at most once a year. |
| Together | "Mom & Dad" | The best photos with both people in them, across the years | 20 or more photos together. A pair at most every 60 days. |
| Revisit the moment | "Revisit the moment" | One photo or short clip, at least a year old, never used in a memory before | Favourites and 5-star first. Otherwise the best photo of an older busy-day event (over a year old, never shown, none of its photos used in the last year; at most 3 events tried). At most once a week. |

- **Finding pairs.** The photos of the 20 most-photographed named people list who is in each photo.
  Every pair of named people on a photo is counted once. Pairs are only read on a morning when the
  rotation actually reaches "Together".
- **Reading only what is needed.** Each person theme reads only the dates it uses: this calendar
  month in each earlier year, or the earliest and latest years, or the photos with both people. A
  person with tens of thousands of photos costs the same few reads.

**Calendar memories** are made on their dates, like Best of last month, before the other themes
that morning.

| Memory | Title | When | Photos |
| --- | --- | --- | --- |
| Season | "Monsoon 2025", "Winter 2026" | The 1st to 3rd of the month after a season ends. Winter is December to February, named by its January; summer March to May; monsoon June to September; autumn October and November. | The season's best 20, spread across it. Needs 30 or more photos. |
| Year in review | "2026 in review" | Once, 26 to 31 December | The year's best 25, read month by month so every month is covered |
| Diwali, Holi | "Festival of lights", "Colours of Holi" | On the festival's day | The festival day and the day after in each earlier year, about the same number from each year. Needs 2 or more earlier years. Photos whose captions mention the festival come first: diyas, lamps, rangoli, fireworks, candles; or colour, gulal, powder. |

- **Festival dates** come from a table for every year from 2000 to 2035, each date checked against
  at least two published lists. Where lists differ by a day, the day after is read as well, so
  both are covered.

| Number | Value | How it was set |
| --- | --- | --- |
| Years needed for "over the years" | 3 earlier years, 8 photos | Judgment. |
| "Then and now" gap | 5 years | Judgment. |
| Good photos needed in a "then" or "now" year | 3 | **Measured:** on the test library, a person's first year with any photo had 4 small old photos, which came down to one or two after the picker, so that year can't be "then". |
| Photos together for a pair | 20 | Judgment. |
| Rest periods | person 120 days, pair 60 days, then-and-now a year, moment a week | Judgment, in line with Spotlight's 120 days. |
| Revisit the moment, fallback | best photo of an older event | **Measured:** the test library had 2 favourites and no 5-star photos over a year old, so favourites alone would run out in two weeks. |
| Season photos needed | 30 | Judgment. |

### How photos are picked

The same picker serves every theme. It is plain rules over facts Immich already knows, and it runs
in milliseconds. The steps:

1. **Leave out what does not belong:** screenshots, screen recordings, documents, stickers,
   forwarded images (judged from their file name and details: a PNG or similar with no camera
   details, unless it is a favourite or has a named person), photos with a hidden person, rejected
   photos, tiny images (under 0.3 megapixels), photos that are stacked under another, Memento's
   own creations.
2. **Measure quality** on the best candidates from Immich's small thumbnail: how sharp it is (the
   spread of a standard edge filter), and how it is exposed. Blurred, too dark or blown-out photos
   are dropped. Each photo is measured once and remembered, at most 120 per memory and 400 per person
   per run, so a big library cannot hang a night.
3. **Score** the rest: favourites (+3), 3 to 5 star ratings (+1 to +3), named people (up to +3), faces
   Immich has no name for (a little), a real camera, a larger size, and sharpness (up to +1.5). In a
   Spotlight, photos of that person alone or with one other score higher, and crowds score lower.
4. **One shot per moment.** Photos taken within 20 seconds of each other, or in one Immich duplicate
   group, are one moment, and only the best is kept.
5. **Spread across the event.** The event's time is cut into as many parts as photos wanted, each
   part gives its best, picks are at least 90 seconds apart, and at most 20% are videos (2 seconds
   to 5 minutes long).
6. **A 60-day reuse rule.** A photo in one memory is not used in another for 60 days, unless too few
   are left.

| Number | Value | How it was set |
| --- | --- | --- |
| Blur cut-off | sharpness score below 15 | Judgment. |
| Dark and blown-out | brightest 2% below 70, or darkest 2% above 185 (out of 255) | Judgment. |
| Moment | 20 s | Judgment. |
| Minimum gap | 90 s | Judgment. |
| Picking cost | a person with 10,000 photos in under 0.3 s and about 150 MB; 10 such people in 15 to 27 s | Measured. |
| Quality checks | 178 photos in 7 s on the real server | Measured. |

### Nudity filter (the "Keep nudity out of memories" switch, off by default)

With the switch on, no new memory, Memento's or Immich's, shows a photo or video with nudity
(exposed breasts, genitals or buttocks), for every account. Swimwear and underwear are fine. Each
photo is checked once, and a photo not yet checked stays out.

- **Two steps.** NudeNet, two small open object detectors (a fast one and a larger one), looks at
  Immich's preview and, for a video, up to 12 frames of the original (one per 5 seconds, at least 4).
  It flags a photo when either detector is at least 0.3 sure of an exposed breast, genitals,
  buttocks or anus. NudeNet alone flags shirtless men, receipts and the moon, so a flagged photo is
  then shown to the caption model with one question: "Does this photo show nudity…? Answer with one
  word: yes or no." For a video it sees up to 3 flagged frames (or the best one). A "yes", or a
  probability of yes above 0.5 on any frame, keeps it out; otherwise it is clear.
- **Where it runs.** Inside the night and day caption runs, before captions: the scan runs in the
  creations image with no network, read-only access to the photos, write access only to its own
  folder (nothing the host's scripts run or hand to Immich's database), and the limits in section 1; the
  question uses the caption model already loaded for captions. NudeNet's code is not used: the
  scanner is Memento's own reading of its published models, which Ansible downloads with
  checksums onto the server and never puts in an image.
- **What is kept.** One verdict per photo in Memento's database (never an Immich tag): clear,
  candidate (flagged, not asked yet), kept out, or failed (3 failed tries; it stays out for good).
  The question's frames wait in a folder outside the database and its backup, and are deleted once
  the photo has a verdict. Verdicts of photos deleted from Immich are removed at night.
- **Memento's memories and creations** use only photos checked clear. A queued creation with any
  other photo is dropped, and a Sunday card leaves such photos out.
- **Immich's memories** (on this day, birthdays, and Memento's own memories, which are Immich
  memories too) are cleaned each hour at 5 past: a photo kept out or failed is taken out of a new
  memory at once, and an unchecked photo in the 2 hours before the memory shows. It uses the
  same database change Immich makes when a photo leaves a memory, so the apps are told through
  Immich's own sync and an emptied memory disappears. Before changing anything, it checks that
  Immich's memory tables and triggers are as expected and that every removal was recorded for the
  apps; otherwise nothing changes and the job shows as failed. Only memories made after the switch
  was turned on are touched, never a creation, and never more than 100 photos in one hour: kept-out
  photos first, and if more are waiting the job shows as failed and the rest go the next hour.
- **Switching off** stops the checks, the filtering and the removals at once. Photos already taken
  out of a memory stay out.

| Number | Value | How it was set |
| --- | --- | --- |
| NudeNet flag | 0.3 on either detector | The trial's setting (January 2027, two whole libraries). |
| Kept out | the word "yes", or p(yes) above 0.5 | The owner's choice: errs towards keeping a photo out. |
| Frames | preview plus one per 5 s, 4 to 12; up to 3 flagged frames asked | The trial's setting. |
| Unchecked photos in Immich's memories | taken out in the last 2 hours before the memory shows | Judgment: the last hourly run before it shows. |
| Most photos taken out in an hour | 100, kept-out ones first; the rest wait and the job shows as failed | Judgment: a guard against a wrong list. |
| Failed tries before a photo stays out | 3 | Judgment, as for captions. |

---

## 10. Weekly creations

Immich has no collages, recap videos, animations or cinematic photos. Memento makes four kinds,
once a week for each person.

### The weekly pick

- **When.** Each Sunday, in the 07:05 run, each person's week is looked at. At most one **card** a
  week per person.
- **Which memory.** Among the themed memories made in the last 7 days that have something to make,
  the week's best gets the creations. "Best" means by theme first (year in review, then trip, then
  festival, then big day, then season and best of month, then together, person over the years and
  Spotlight, then topic), then by how good its photos are, then the newest. Every other proposal of
  that person is skipped for the week.
- **Which creations a theme can get.**

  | Theme | Collage | Recap video | Animation | Cinematic photo |
  | --- | --- | --- | --- | --- |
  | Trip | yes | yes | yes | yes |
  | Big day | yes | yes | yes | yes |
  | Best of last month | no | yes | yes | yes |
  | Spotlight | no | yes | no | yes |
  | Topic | yes | yes | no | yes |
  | Season | no | yes | yes | yes |
  | Year in review | yes | yes | no | yes |
  | Diwali, Holi | yes | yes | no | yes |
  | Together | yes | yes | no | yes |
  | Person over the years | no | yes | no | yes |
  | Then and now, Revisit the moment | no | no | no | no |

- **No repeats.** A new memory's creations leave out photos from the days of any memory that got
  creations in the last 6 months. If too few photos are left, there are no creations and the pick
  moves on. Year in review is the exception: a round-up of the year includes its best events.
- **The card.** A creation is a real photo or video saved into the person's library. When all the
  week's creations are done they go into a memory card of their own ("on this day" type, like the
  themed memories), shown Sunday to Tuesday, collage first.
- **Where they are filed.** Each person has albums called Collages, Recaps, Animations and Cinematic.
  Each creation has the tag "Memento/Creations". A creation is dated at its event, with the date,
  time zone and first location written into the file itself, so it sits in the timeline where the
  event was. (Collages and recaps are dated one and two seconds before the memory's first photo so
  they sort next to it. Animations and cinematic photos use their own photo's time and place.)
- **Memento's own features ignore creations.** Live albums do not add them, night captions skip them,
  and they are never source photos. Immich still finds faces in them, and that cannot be switched
  off per photo. Each person can turn creations off, and delete any they dislike.
- **The key.** Creations use the person's memories key: it can read photos, view previews, upload,
  make memories, tags and albums. It cannot change, download or delete existing photos.

### How a creation is rendered

The service decides what to make and hands the creations container a folder of files (Immich's
previews for photos, its playback copies for videos). The container renders, and the service
uploads the result.

- **One job at a time for everyone**, in a queue that survives restarts. It never starts in the
  quiet hours (00:30 to 07:00) or if the job's time limit would end inside them. More people mean a
  longer queue, never more memory.
- **Per person**, at most 6 jobs wait; 60 in all. A failed job is tried again after 30 minutes, then
  60, then dropped after 3 attempts. A job a crash left half-done goes back in the queue.
- **The container is locked down.** No network. Not root. Read-only files, no extra privileges, a
  fixed number of processes, 1 GB memory (swap off), 1.5 processors, and the lowest priority. It
  never sees keys or Immich. It only sees the files it is given, and a file name it reports back is
  never trusted.
- **Tools:** libvips for photos, ffmpeg for video, ONNX Runtime for the depth model.

| Number | Value | How it was set |
| --- | --- | --- |
| Load test | 10 people at once peaked at the same memory as 1: service about 113 MB of its 512, container about 613 MB of its 1 GB | Measured on the Mac with the server's limits. Killing the container or the service mid-render cost one try and left no files behind. |
| Final load test | weekly collages and recaps for 10 people in about 15 minutes, service peak 120 MB, container peak 489 MB | Measured, same test. |
| Request time limit | Web requests give up after 300 seconds, so renders are started, then polled, rather than waited on | Measured: found in the load test. |
| Storage | about 65 MB a month for one person in practice; worked out on paper, about 115 MB a month typical and 245 MB at most | Measured on real use; the paper figures are estimates. |
| Render time limits | collage 2 min, recap 15 min, animation 3 min, cinematic 3 min; output at most 20 MB, 150 MB, 30 MB and 20 MB | Judgment. |

### Collage

- **Made from:** the memory's already-picked photos. It uses 6 photos if the memory has 12 or more,
  4 if it has 4 to 11, and 3 or 2 if it has that few. Fewer than 2 means no collage.
- **How the photos are chosen:** the best by score, spread across the event's time.
- **How it is rendered (libvips):**
  - Templates for 2, 3, 4 and 6 photos, on a landscape (2400 by 1800) or portrait (1800 by 2400)
    canvas with 16-pixel gutters, on a soft off-white background.
  - The layout that crops the photos least wins: the widest photo goes in the widest cell, and so
    on, and the shape that wastes least is picked.
  - Each photo is cropped to its cell around its faces, using Immich's face boxes, so faces are not
    cut. If all the faces fit they are centred; if not, the biggest face is. The face sits a little
    above the middle of its cell, so bodies are not cut off.
  - Photos are converted to the standard sRGB colour, scaled with a high-quality filter, and saved
    as a JPEG at quality 88.
- **Limits:** 2 to 6 photos; a group photo with over 50 faces is handled.
- **Dated and stored:** as above, one and two seconds before the memory's first photo, carrying
  the first location; in the Collages album.
- **Measured:** under 1 second and about 75 MB on the Mac; 4.3 seconds for 6 photos (0.9 MB) on the
  real server; about 3 seconds in the dev setup.

### Recap video

- **Made from:** the memory's picked photos (at least 8) and up to 4 short clips from its videos,
  in time order. Videos need a frame of at most 9 megapixels (no 8K, which always hits the memory
  cap).
- **How they are chosen:** up to 20 photos (best, spread across the event) and up to 4 videos (the
  best-scoring ones). The photos' quality scores include the sharpness check.
- **How it is rendered (ffmpeg):**
  - Each photo is held 3.5 seconds with a slow zoom (12%) toward its faces. A portrait photo sits
    on a darkened, blurred copy of itself, so it fits the 16:9 frame without cropping.
  - Each video gives about 4 seconds taken from a little before its middle.
  - Pieces are joined with 0.6 second crossfades, in 1080p at 25 frames a second, as H.264 that every phone
    and browser plays.
  - Each piece is rendered separately and the parts are joined without re-encoding, so memory stays
    flat however long the video is.
- **Music.** A track is picked from a folder of royalty-free instrumental tracks. The moods follow
  the theme: trips adventure or upbeat, big days festive, the month upbeat or calm, Spotlights calm,
  topics upbeat or calm, and a memory whose newest photo is over a year old nostalgic. The track
  loops if needed, fades in over 1 second and out over 2, and is stored at 128 kbps. Which track is
  decided by the job, so a retry gives the same one. Ten tracks were chosen by a research pass across
  moods (upbeat, calm, nostalgic, festive, adventure, Indian festive, Indian calm), then approved by ear. The music's licence allows use in videos but not passing the
  files on, so the repo lists the tracks and where to download them, and the setup guide asks the
  user to download them. Without music, recaps are silent.
- **Limits:** a render may take up to 15 minutes and be up to 150 MB.
- **Dated and stored:** one second before the memory's first photo; first location; in the Recaps
  album.
- **Measured:**

  | Test | Result |
  | --- | --- |
  | 15 photos and 2 clips, a 51-second video, on the Mac | median 83 s; the largest took 80 s at the server's 1.5 processors and 493 MB |
  | On the real server | 12 items, 112 seconds, about 370 MB, 11.7 MB of video |
  | A recap with music on the server | 58 seconds long, 19 items, made in about 3 minutes |

### Animation

- **Made from:** a burst of near-identical photos from the memory's event. It looks at every photo
  of the event, not only the picked ones, so it can find a burst the picker kept one shot of.
- **How the burst is chosen:**
  - A run of photos of one shape, each taken at most 5 seconds after the one before, all within 12
    seconds, with 3 to 12 frames (more are thinned evenly).
  - Memento's own creations and edited copies never count, so a photo saved twice with filters
    cannot flicker.
  - The run with the best-scoring photo wins (more frames breaks ties).
  - The container then checks the frames really look alike: each is shrunk to a 16 by 16 grey
    thumbnail and compared with the one before (a correlation of at least 0.5). The longest unbroken
    stretch is used. If it is under 3 frames, the job is "unsuitable" and not retried.
- **How it is rendered:** the frames are lined up with ffmpeg's video stabiliser in tripod mode
  (limited to a shift of 4% of the width and a turn of about 2 degrees), and if that fails the
  unaligned frames are used. They play forward, then back, as a silent loop at 5 frames a second
  (6 for 10 or more frames), repeated to last at least 2.4 seconds. Up to 1080p, H.264.
- **Limits:** 3 minutes, 30 MB.
- **Dated and stored:** at its own first photo's time and place; in the Animations album.
- **Measured:** 1 to 3 seconds, 200 to 325 MB, about 1 MB a file (at most about 3.5 MB). A real
  3-shot burst took 3 seconds and 1.1 MB.

### Cinematic photo

- **Made from:** one still photo. The best photo of the memory with one or two people in it, or
  else the best photo.
- **How it is rendered:**
  - Depth Anything V2 Small, a small open depth model (compressed, fetched and checked against a
    checksum when the container is built, never at run time), estimates how far away each part is.
    It runs on the processor at a size of about 518 pixels on the long side.
  - The code separates the subject from the background using the depth and, where there are any,
    the face boxes. It checks the scene first: the depth must have clear edges and the subject must
    fill between 3% and 85% of the frame. Otherwise the job is "unsuitable" (no clear subject in
    front of a background) and is not retried.
  - It draws a 5-second slow push-in with a slight sideways orbit around the subject. Each layer
    moves by its depth. The area that the move uncovers is filled with a blur of its surroundings.
    The drift direction alternates from one photo to the next.
  - 25 frames a second, up to 1080p, H.264, silent.
- **Limits:** 3 minutes, 20 MB.
- **Dated and stored:** at its own photo's time and place; in the Cinematic album.
- **Measured:** 2 to 8 seconds and 200 to 370 MB per photo on the Mac at the server's limits, 0.5 to
  3 MB per video. The container's image grew from 445 MB to 723 MB on disk. On the real server, a
  one-person photo took 24 to 31 seconds (depth 2.6 to 6 seconds, drawing 20 to 25 seconds), about
  336 MB, 0.7 to 0.8 MB of video.

---

## 11. Storage saver

### What it does

Each person chooses how their phone backs up, like Google Photos:

- **Original** (the default).
- **Storage saver, high:** videos fit inside 2K (2560 by 1440) at about 8 megabits a second.
- **Storage saver:** videos fit inside 1080p (1920 by 1080) at about 4 megabits a second.

The copies are made on the phone, before upload, using its own video chip. It works on Android and
on iPhone. The website shows the setting but keeps originals: shrinking in a browser is slow and
can run a phone browser out of memory, and website uploads are rare. A manual upload in the app
follows the setting too.

It sits behind an admin switch (off by default) and one setting per person, stored by the Memento
service. Switching applies to new uploads only. Only Memento's apps shrink; the stock Immich app on
the same account would still upload originals.

### The hard part: recognising the copy

Compressing is easy. The hard part is that Immich and its apps match a phone photo to its backup
by an exact fingerprint of the file (a SHA-1). A smaller copy has a different fingerprint, so a
naive app would upload it again every run, show it twice, never offer "Free up space" and never
reach 100%.

The fix: the small copy carries the original's fingerprint as a note in Immich's per-asset
metadata, and the app pairs the phone's photo with the copy after each sync, in the same way Immich
already links iCloud photos.

**Test 1 (the link), on an Android emulator against a throwaway Immich.** A test app with its own
app ID and synthetic files. Result: passed all three: (a) the photo appears once in the timeline,
(b) it counts as backed up with no re-upload, (c) "Free up space" offers it. Both orders work (copy
first, or the phone hashing first). The real build also adds: a key of its own, the phone's real fingerprint kept in its own
column, undoing the link when the server copy is permanently deleted, and clearing the saved
fingerprint when a photo is edited on the phone.

**"Free up space"** warns that only the smaller copy is kept: the full-quality original is gone for
good, and Deep Archive holds only the small copy.

### Test 2: does shrinking on the phone work?

On a real Pixel, with a debug-only test app, one clip after another, 4 megabits a second, HEVC,
the phone's hardware encoder, the phone unplugged at about 40% battery:

| Clip | Before | After | Time | Battery |
| --- | --- | --- | --- | --- |
| 1080p30, 52 s | 127 MB | 27 MB (21%) | 6.5 s | 0.03% |
| 1080p60, 90 s | 334 MB | 52 MB (16%) | 22 s | 0.10% |
| 4K30, 90 s | 486 MB | 47 MB (10%) | 20.5 s | 0.09% |
| 4K60, 105 s | 845 MB | 69 MB (8%) | 47.5 s | 0.21% |

The phone stayed cool (37.6 degrees Celsius at most). Date and rotation were kept exactly. A test
clip with a made-up location kept it to within a metre. A 60 fps request overshoots slightly (4.4 to
5 Mbps for a 4 Mbps ask). In the background (screen off, phone locked) the 4K60 clip took 3% longer
and the job was not stopped. One 10-minute background run would fit about 19 minutes of 4K60
(extrapolated; heat on long runs was not measured). The same clip on the server's two processors
would take about 16 minutes, and the server has no video chip.

### The numbers behind the two levels

| Number | Value | How it was set |
| --- | --- | --- |
| 1080p, 4 Mbps | about 31 MB a minute | Compared with testers' measurements of Google's copies (about 2.5 to 4.2 Mbps), then confirmed in test 2. |
| 2K, 8 Mbps | about 60 MB a minute, against about 480 MB a minute for 4K60 as shot (64 Mbps): about 8 times smaller | Measured on real 4K60 phone videos. |
| 8 Mbps on the 4K60 clip | 107 MB (13%) against 69 MB (8%) at 4 Mbps; the same time and battery | Measured in test 2. |
| A saved copy must be smaller | at least 20% smaller, else the original uploads | Judgment. |
| Already small | no resize needed and at most 25% above the target bitrate: left alone | Judgment. |
| Keyframes | one a second | Measured: see below. |
| Time limit for a shrink | twice the video plus a minute | Judgment. |

**How the high level was chosen.** A comparison of 2K and 1080p at 4 and 8 Mbps showed 1080p
already looks clean at about 5 to 6 Mbps. At 2K, 8 Mbps buys sharpness that shows on laptops and
TVs, while fast motion stays about as clean as 1080p at 4 Mbps. So the high level is 2K at 8 Mbps.

### The rules

| Kind | Shrunk | Kept as it is |
| --- | --- | --- |
| **Video** | Fit inside the level's frame by both sides (so a tall 1080 by 2424 screen recording becomes 856 by 1920, exactly Google's size). HEVC, at the level's bitrate, a keyframe every second, the original frame rate, rotation, date and place, sound copied untouched. Never enlarged. | Over 60 frames a second. Already small. A copy not 20% smaller. A shrink that fails or runs too long. Live Photos' and motion photos' videos. |
| **HDR video** | Shrunk, and stays HDR (10-bit). On iPhone, Dolby Vision's extra data is kept too. | On Android, a phone whose encoder cannot keep the video HDR: the original uploads full size. Media3 (the library that does the shrinking) does not fail in that case: it quietly flattens the video to standard colours and still reports success. So the app watches for its "fallback applied" notice and stops the shrink at once. |
| **Photo** (JPEG, HEIC) | Over 16 megapixels is shrunk to 16 MP. Saved again at quality 85 (HEIC stays HEIC on iPhone). Date, place and orientation kept. | A copy not 20% smaller. |
| **HDR photo** | On Android 14 and later (Ultra HDR) and on iPhone (HDR gain map), the HDR layer is carried into the copy. A copy that does not decode with its HDR layer is dropped and the original uploaded. | Android 13 and older keep Ultra HDR photos full size. |
| **Screenshot** (PNG with no see-through pixels) | Becomes a JPEG. | A PNG with transparency. |
| **Motion photo, Live Photo, Portrait-mode photo** | Live Photo: the picture is shrunk and the video part uploads untouched. | A Pixel motion photo (one file) and a real Portrait-mode photo (depth data kept for editing in Apple Photos and Google Photos) stay whole. An ordinary iPhone photo with depth data is shrunk and the depth dropped, like Google. |
| **Slow motion** | Shrunk like any video on both phones. | Over 60 frames a second. |

### The Google comparisons that set the rules

Google publishes little: photos over 16 MP are resized to 16 MP and recompressed, videos over
1080p become 1080p, and some files are "not eligible" (portrait photos with depth, and, as
reported in 2024, Ultra HDR photos). It publishes no bitrate, codec or JPEG quality. So every
rule was set by backing the same files up to both Google Photos and Memento and comparing what
came back.

| Item | What Google did | What Memento does | Verdict |
| --- | --- | --- | --- |
| iPhone 4K60 Dolby Vision video, 50 s | 1080p 60 fps VP9, 10-bit HLG, 4.07 Mbps, 26.4 MB, Dolby Vision dropped. So Google does shrink HDR video, and keeps it HDR. | 1080p 59.94 fps HEVC, 10-bit HLG, 4.26 Mbps, 27.8 MB, Dolby Vision kept. | Same. |
| Pixel 4K HDR video, 22 s | After Google had processed it (13 minutes): 119 MB became 12.6 MB (1080p VP9, still HDR). | Shrunk, and stays HDR when the phone's encoder can keep it. | Same. |
| Pixel Ultra HDR photo | 1.85 MB became 0.75 MB: quality about 94 to about 75, HDR layer kept (rebuilt at a larger size). | Shrunk at quality 85, HDR layer kept. | Same rule, higher quality. |
| Pixel motion photo | Byte-for-byte the original. | Kept whole. | Same. |
| Pixel portrait photo | Byte-for-byte the original. | Kept whole. | Same. |
| Pixel panorama (25.6 MP, Ultra HDR) | 16 MP, quality about 74, HDR kept, 0.89 MB. | 16 MP, quality 85, HDR kept. | Same rule, higher quality. |
| Messaging-app photo | Re-saved at about 74, same size (-27%). | Re-saved at 85 only if that saves at least 20%. | Slightly different on purpose. |
| Pixel screenshot (PNG, 978 KB) | A JPEG of 141 KB (-86%). | Becomes a JPEG. | Same rule. |
| Pixel screen recording (1080 by 2424) | 856 by 1920, 2.65 Mbps. | Fits inside the frame by both sides: 856 by 1920. | Same. |
| iPhone 24.5 MP HEIC with depth | A 16 MP JPEG with an HDR layer, quality about 75, depth dropped. | The same kind of copy, depth dropped. Only real Portrait-mode photos (marked by the iPhone's photo library) stay full size. Keeping a photo's depth data adds 160 to 340 KB, so a shrunk copy would save only 6% to 19% and fall under the 20% minimum; dropped, it saves about 25%. | Same. |
| iPhone Live Photo | Shrunk the picture, kept the video byte for byte. | Same. | Same. |
| iPhone slow motion | Kept byte for byte. | Shrunk on both phones. | **Different on purpose.** Both phones deliver a finished 30 fps file, so keeping it full size preserves nothing (87.6 MB became about 31 MB for an 8-second clip). |
| iPhone PNG screenshot (6.5 MB) | A JPEG of 0.13 MB. | A JPEG of 394 KB. | Same rule. |

Two more findings shaped the final state:

- **Keyframes.** Side by side in a browser, Google's copy of an iPhone video looked a little sharper.
  The cause was in our file, not the codec: Apple's encoder had made a full new picture about every
  0.47 seconds, spending 24% of the data on them. Google's was every second (14%). Both phones
  now make a keyframe every second.
- **Frame rate.** Google turned a 30 fps video into 60 fps (most added frames were likely blended
  rather than repeated). Memento keeps the original frame rate.

### What it saves

At Original, new files arrive at about 2.4 GB a month on the test library (estimate, from the
Pixel's video rate). Shrinking videos only brings that to about 1.3 GB a month. Shrinking HDR photos too
lowers it further. This puts off the first paid overflow storage by a couple of years, for a saving
of roughly $45 over ten years (estimate). Existing files are not changed: most of the first
library was already Google's compressed copies.

---

## 12. Admin, switches and the apps

### The apps

- **The website.** Immich's own website (SvelteKit) with Memento's changes added: buttons, pages
  and a "Memento Features" section in the admin settings. Memento's additions mostly live in their
  own folders, and the edits to Immich's own files are kept small, so upgrades to a new Immich
  release stay a manageable job. The patched website is laid over the official Immich server image.
  Immich's server program itself is unchanged.
- **The Android app.** Immich's Flutter app with the same additions. Memento builds it itself,
  with the exact tool versions Immich pins, and signs it with its own key, so it installs next to
  Immich's official app and can be updated over itself. A release run builds and signs it on GitHub.
- **The iPhone app.** The same Flutter app. Most features are shared code. The two that need Apple's own
  libraries have Swift code: Adjust's full-size save (Core Image and ImageIO) and Storage saver
  (AVFoundation for video, ImageIO for HEIC photos). There is no iPhone app to download, because
  that needs a paid Apple developer account: you build it on a Mac with a free Apple ID. A free
  Apple ID's app stops opening after 7 days and has to be installed again. iOS does not let a background upload
  shrink anything, so items to be shrunk wait until the app is open, or for iOS's longer overnight
  run.
- **Name and look.** Every "Immich" in the apps became "Memento" (over 1,300 texts across 89
  languages, leaving the ones about the Immich project itself), with its own icon.

Android and the website always match: feedback on one applies to both. Each keeps its own page
layout. The shared files (the filter list, the Auto settings, the AI tool list) are single files that
both apps read, so they cannot drift apart. Anything visible follows Immich's own look.

### Admin on the phone

Immich's own Android app has no admin controls, so Memento's has Settings, **Memento admin**, for
admins only:

- **People:** each person's storage, quota and AI edits this month; add people; make or remove
  admins; reset a password; remove or restore a person.
- **Limits:** each person's AI-edit daily limit (set for one person, it replaces the default for
  them; the monthly limit for everyone together still applies).
- **Logged-in devices.**
- **Every Memento switch.** The service describes each switch (title, explanation, range), so the
  app draws its list from that and a new switch needs no app update.

How it works: people, storage and logins use Immich's own admin API (the one its web admin uses).
AI-edit usage and per-person limits come from the Memento service, for admins only and never with
an API key. Adding a person always makes a normal user; admin rights are given afterwards with a
confirmation. The password is made on the phone (16 easy-to-read characters) and shown once to pass
on, because Immich sends no email. Every change is confirmed, only one runs at a time, and nothing
can be done to your own account here.

What "revoke access" can mean, from Immich's own code: removing a user signs them out everywhere at
once and can be undone for 7 days, then the account and photos are deleted. Resetting a password
does not sign anyone out. Immich has no "suspend".

---

## 13. Backups and restore

### What is backed up, and how

Every night at 04:00 the server copies its photo library to **Amazon S3 Glacier Deep Archive**, a
very cheap and slow storage class, with rclone. Everything is encrypted before it leaves the server,
and file and folder names are encrypted too, so the cloud only sees scrambled files.

| What | How | Why |
| --- | --- | --- |
| Photos and videos (the originals and uploads) | Every night. | Everything else can be rebuilt from them. |
| Immich's database | The newest nightly copy, once a week, on Sundays, replacing last week's. Replaced copies are kept 180 days, so about six months of weekly copies exist. | Immich makes a copy itself at 02:00 and keeps 7. A weekly off-site copy is enough, and each file stored costs money for at least 180 days. |
| Memento's own database | The service saves a consistent copy every hour. The nightly backup sends it. | It holds live-album rules, keys, switches, captions and the AI-edit log. Losing it would silently switch off everyone's live albums. |
| Not backed up | Thumbnails, and the playback copies of videos. | Immich rebuilds them from the originals. |

The backup **only adds**: a photo deleted in Memento stays in the backup. The server's backup user
can add and read, but cannot delete or thaw. The limit: photos go off the server nightly, but
Immich's database only weekly, so after a total loss every photo comes back, but the last few days
of changes (albums, people's names, date edits) may not.

### How the cost was kept low

| Finding | Number | What was done |
| --- | --- | --- |
| Deep Archive charges a little for every file uploaded | about $0.05 per 1,000 files | The first full backup uploaded 39,300 files (about 19,800 photos and videos, plus about 17,400 small sidecar files from a Google Takeout import) and cost $2.21, once. |
| Listing files folder by folder | about 1,850 folders; about $0.35 a month | Asking for the list 1,000 at a time cut that to under $0.02. |
| Immich's playback copies of videos | 4.9 GB had already been uploaded | Left out of the backup (they are rebuilt), and the 4.9 GB deleted. |
| A database file can change without changing size | | The backup normally decides what to re-upload by size alone. The database's own job compares size and time instead. |
| Steady-state bill | about $0.10 a month for about 73 GB | Measured from the cloud bill (about $0.08 for storage rent, the rest per-file charges). |

### Restore

A backup is not proven until a restore works. One archived file was thawed (the standard tier, about
4 hours), downloaded and decrypted on a different computer using only the passwords from the
password manager, and it matched the server's copy exactly. A restore costs more than a backup:
about two days to thaw, a thaw fee, and the download fee, around $90 a terabyte at the time of
writing. Restoring everything means putting back the originals and Immich's last weekly database
copy, then letting Immich rebuild its thumbnails and playback copies. The steps, and the "restore
one file" steps, are in the setup guide (docs/setup-prod.md, "Backups and restores").

Reversing a change is covered in the upgrade guide: put the old code and the old database back
together, because Immich and Memento both update their database when a new version starts and an
older version cannot use the newer one. So before any upgrade, a fresh database copy is put aside.

### Housekeeping

Immich's nightly database copy is about 175 MB, and 7 are kept. Downloaded update files are
deleted weekly, and system logs are capped at 200 MB. Every deploy ends by removing old images,
builds and database copies, keeping the live one and the one before.

---

## 14. Releases and testing

### Releases

Every push to the main branch is read by a release tool. Commit messages follow the Conventional
Commits style, and they decide the version:

| Commit starts with | Release |
| --- | --- |
| fix or perf | a patch version (1.0.0 to 1.0.1) |
| feat | a minor version (1.0.0 to 1.1.0) |
| a breaking change | a major version |
| docs, chore, refactor, test, ci, build, style | none |

When a release is due, GitHub builds, for ARM64 and x86-64:

- **four images:** the Memento service; the question reader (with its model built in and checked by
  a checksum); the creations container; and the server image, which is Immich's own image with
  Memento's website inside;
- **the website** as a download, with a checksums file;
- **the signed Android app.**

The images go to GitHub's container registry. A fork builds its own, into its own packages. The tool
is pinned to an exact version and checked by its checksum, and every action in the workflow is pinned
to an exact commit.

A server **runs a pinned version** and is updated on purpose (a dry run, then a typed yes), never by
automatically pulling the newest. Building from source on the server stays as the other way. A rollback is to put the older
version back, or clear the pin.

### Making it runnable by anyone

The goal was: anyone can clone the repo, fill in one settings file, and get Memento running in dev or
prod, depending on nothing of the author's. To prove it, a real run from a fresh clone with no
secret vault was compared with the live server: its settings files came out byte-identical and
nothing restarted. Dev starts from nothing in about 1 minute 40 seconds, needing only Docker, with
made-up test photos and a free fake in place of Gemini. A fresh clone in a fresh folder reached
healthy containers in about 2 minutes 13 seconds and answered a test Ask question from the
downloaded model. Some of Immich's own settings (the search model, the video codecs, the storage
template and so on) stay a clearly marked manual step in the guide, because Immich's settings file
would grey out its whole Settings page.

The licence: Memento's own code is MIT. Immich's code, with Memento's changes to it, stays AGPL-3.0.

### Testing

- **Automated tests:** about 270 for the service and about 1,850 for the apps, plus tests for the
  reader and the creations container. A "parity" test makes sure the website and Android give the same
  pixels and the same preset texts. A test only counts if it fails without the fix, so that is
  checked too.
- **A fresh review of every feature** before it ships, by a reviewer that did not write the code,
  followed by one round of fixes. Config-only changes skip it.
- **Load tests** with ten test users, real images and videos, the server's memory and processor
  limits, and deliberate breakage (killing the container or the service mid-render).
- **A throwaway Immich on a laptop** for every screen, so nothing touches the real library.
- **Evaluation sets that nothing trains on,** for Ask (section 7).
