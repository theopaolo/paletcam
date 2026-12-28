# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and releases use [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Production/preprod artifact boundaries, bounded offline caching, deterministic release provenance, and exact-artifact browser gates with enforced skip allowlists.
- Atomic, versioned palette metadata, master-photo, preview, maintenance-marker, and durable leased remote-cleanup outbox storage.
- Versioned, size-bounded palette backup import/export with image-container validation and transactional rollback.
- An exact SHA-256 manifest for the complete 216-image preprod reference corpus and a cardinality-enforced preprod PWA report.
- Bounded streaming reads across active and rotated daily log segments, plus persistent-volume readiness reporting for the log service.
- Exported images carry their palette as an XMP packet — a JSON array of hex colours and nothing else — so another application reads the colours from the file instead of sampling pixels. The packet rides in the WebP `XMP ` chunk, the JPEG `APP1` segment, or the PNG `iTXt` chunk depending on the export. The app only writes it, never reads it back. See `docs/palette-image-metadata.md`. Stored previews stay untouched, and platforms that re-encode on upload still strip it.
- Favourite captures, marked from the viewer or a multi-selection, with a toolbar filter that narrows the collection to starred captures. Prints mark the state with a yellow grosgrain ribbon. Favourites are device-local: they are never written to a backup and never restored from one, so importing a file leaves the shortlist on each device untouched.

- A community gallery inside the app: a footer button at the bottom left opens the latest public catches in a panel that slides in from the left (the collection slides in from the right). It is the collection's own gallery on public data — the same views (grid, mosaic, spectrum), zoom, color search and viewer with its flip — and it pages in older catches as you scroll or swipe on. The viewer is read-only (no share, export, publish, delete or favourite). It reads the new public `GET /api/v1/catches` endpoint (no account needed), shows a retry when offline, and the CSP now lets `img-src` load pictures from the community origin. Signed in, the viewer's star collects the catch into the reader's collection on the site (the default one), a star-shaped button in the toolbar, with the number of collected catches in its pill, switches the gallery to that collection (read from the new `GET /api/v1/collection`, paged like the feed), and collected catches carry the same ribbon as starred captures. Collecting needs the new `PUT`/`DELETE /api/v1/catch/{id}/collect` endpoints, and the feed flags `collected` for a signed-in reader.

- With the pins on, a tap on the camera image grabs the color under the finger: it takes the place of the closest unpinned stripe and stays pinned as long as it is in view, small accents included. A tap on its marker lets it go. Pins also stay when the camera restarts, after an app switch or a look at the gallery, and let go if their color is no longer there. A tap no longer meters the exposure while the pins are on, a slide up or down still does.
- A calendar view in the collection: one small polaroid per day with the date in its border, and empty days left empty. Today's date is marked in yellow. The photo is the day's favourite, or its latest catch. Each other catch of that day, up to three, is a sheet of its strongest color slipping out from behind. Tapping the calendar button again fits two or three months per row, where a day is a square of up to six of its colors. From there a tap on a month brings it back to full width, where a tap on a day opens that day's photos. Filters apply to it like to the other views. The community gallery has no calendar and shows the grid while the calendar is the saved view.
- A note on the back of a catch, up to 160 characters. The foot of a flipped catch is a slip of paper dyed with its strongest color. Tapping it lifts the slip to the middle of the screen to write on, and every way out saves and lays it back. The note shows with its date, prints on the exported back, travels in backup files and syncs through the online backup. It is not sent to the community. A sync with a device on an older version does not erase it. Single-color catches have no back, so no note.

- A month in color: the small poster at the end of a month's name in the calendar opens a poster to share, save or print (4:5, 2160 x 2700 px). It shows a tick per day in the colors caught that day, then every catch of the month around the hue wheel, photo and palette, favourites wider. The layout fills the page from a single catch up.
- A year in color, from five catches a year. Every color caught is a paper chip, and the same chips tell the whole story: they spell the year, fall into a heap, sort themselves into months, flow as a stream that rises in the months of warm colors and sinks in the cool ones, collapse into one point that opens as the shades of the color of the year, blow away to leave the one color caught only once, circle the favourites and land on the poster as its palettes. Signed in, one scene names the catcher whose catches of that year were collected the most. A tap turns the page, a finger dragged across plays the move at its own pace, a tap on the heap makes it jump. Left alone, the story goes on by itself after six seconds a scene and stops on the poster. The favourites pass in front one after the other. A finger held down or the pause button stops it, and under reduced motion it never turns by itself. It opens from the year above the calendar.
- A poster prints itself: its palettes beat like an equalizer until each photo is drawn and rises out of its own.
- A slip announces a finished month (three catches or more) when the collection opens, and the year from the 1st of December. Each is announced once. Everything is computed on the phone, only the favourite catcher needs the network.

- Prints move like objects. Opening a catch lifts it from its card, its day or the last-catch thumbnail, and closing the viewer sends it back there. Deleting throws it onto an undo slip in its own color, with a ring for the time left, and undoing brings it back. Deleting several shows them as a pile. None of it plays under reduced motion.
- Every message, the install banner included, is a slip of paper like the undo slip: dyed with the catch it speaks of, which it shows for an export, a share or a publication, otherwise with the app's yellow, or red when something failed. When several undo slips are waiting, the latest lies on top.
- A catch can be taken in hand in the viewer, front and back: two fingers zoom and turn it, one finger moves it around once it is zoomed, a tap puts it back. A small tilt squares up when let go. Swiping to the next catch waits until it is back in its place.
- A note takes the place of the brand line on a catch in the grid and the viewer. Exports keep the brand line on the front and the note on the back.

### Changed

- The header's link to the community site is gone: the footer's community key replaces it, and takes over its green "signed in" LED. The app name stays centred in the header.
- The collection's views, zoom and pinch now live in one shared gallery presenter that both the collection and the community gallery draw through; preview cards and the viewer accept a picture URL as well as a stored blob.
- The last-catch thumbnail moved from the bottom left to the bottom right, next to the gallery button, to make room for the community button.
- Database schema advances to version 9. Versions 1–8 upgrade forward in bounded transactions; production rollback must use a forward fix rather than an older app that cannot open the newest schema. Version 8 only adds a sparse `favoritedAt` index to `palettes`, so no records are rewritten. Version 9 adds the backup ledger: every palette gets a unique `backupUid` and a `backupDirtyAt` stamp in the upgrade, and a `backupTombstones` table records local deletions the backup server has not seen yet.
- Collection filtering moved behind a composable filter state, so the published and favourites chips narrow the list together instead of one replacing the other.
- The collection toolbar holds a single row on a phone instead of two stacked ones: the collapse-all button is gone, and pressing the view option already in use folds or unfolds every day group instead. Day headers still fold one group at a time, and swatch view, which has no groups, ignores the repeat press.
- Backup schema remains version 2. Existing valid version-2 backups remain compatible; unsupported or unsafe files fail before writes.
- Incremental backup import/export now accepts a 768 MiB JSON file containing up to 512 MiB of decoded photos, allowing large photo collections without materializing the complete backup in memory.
- Legacy backups with up to 16 colors per palette can be restored without changing the current seven-color capture range.
- Debug pages and the full reference image corpus are preprod/dev-only and are never added to service-worker caches.
- Backup failures now provide separate invalid-file, conflict, interrupted, quota, database, serialization, integrity, and file-handoff recovery guidance with identifier-free metrics.
- The log-service container runs as the unprivileged `bun` user; production rejects the published example credentials and separately rate-limits authenticated dashboard routes.
- Client and server now share an exact telemetry event registry; raw URLs/user agents and unknown events or fields are excluded while a documented ephemeral UUIDv4 supports session-level reliability analysis.

### Fixed

- A collection restored from the backup server can be exported to a file. Photos pulled from the server were stored as `application/octet-stream`, which the export refused. They now get their image type from the file's first bytes, on download and when an already stored photo is read.
- One unusable palette on the backup server (missing photo, unreadable document, or a document the server refuses) no longer stops the sync pass on a device. Backup requests time out after 30 s, 180 s for photos, and disconnecting stops the running pass.
- The sync server fails a request when it cannot read an account's manifest, instead of treating the account as empty and overwriting the index on the next write. Its sweep leaves a photo uploaded less than 24 hours ago alone, so it cannot delete one between the photo upload and the palette that references it.
- On iOS, opening the collection right after returning to the app no longer leaves the camera preview black once the collection closes.
- A palette deleted from the viewer opened on the last catch no longer comes back as a slide after another delete or publish.
- A new page of the community gallery no longer rebuilds the grid and the open viewer slide. A color filter no longer downloads the whole feed.
- The service worker serves each build from its own cache without refreshing it in the background, so a deploy cannot leave an older cache holding a newer `app.js` whose chunks it never stored.

- Pre-v7 published palettes can recover their account binding when an explicit authenticated unpublish succeeds; rejected or concealed not-found responses remain owner-unknown.
- Camera, service-worker update, worker, publication, deletion, backup, and collection lifecycle races now have explicit ownership and recovery boundaries.
- Service-worker caching rejects query-bearing allowlisted variants, preventing unbounded cache-key growth.
- Backup workers and staged atomic commits terminate with the app lifetime; cancellation rolls back before live data becomes visible.
- Bulk collection deletion now uses a cancellable two-operation concurrency cap instead of launching every IndexedDB and remote-cleanup mutation at once.
- Error telemetry keeps free-form messages and stacks on-device and removes palette, remote-catch, user, and request identifiers at both client and log-service boundaries.
- Capture and collection controls stay disabled until their startup handlers and controllers are bound, preventing lost early taps.
- Community publication sends a CORS-verified operation idempotency key, and remote cleanup uses a cross-tab-safe leased IndexedDB outbox.
- Settings backup operations remain single-flight across locale remounts, malformed remote-cleanup jobs are discarded before API use, and local-data reset cannot race pending capture persistence.
- Corrupt authoritative palette metadata is isolated without deleting user data, and a real interrupted IndexedDB upgrade now proves transaction rollback and clean retry.
- Log-service startup now verifies an exclusive write, fsync, close, and cleanup in `LOG_DIR`; readiness continues probing without exposing filesystem work to public health requests.
- Settings backup errors use the defined high-contrast danger color instead of falling back to unreadable inherited text.

### Known limitations

- Physical iOS Safari/PWA and Android Chrome/PWA validation, including low-memory backup import and camera background recovery, remains required before promotion.
- Blob backups now stream within a 768 MiB file, 512 MiB cumulative decoded-photo, 32 MiB per-entry, and 16 MiB per-photo contract; whole-string compatibility remains capped at 32 MiB.
- Exactly-once publication still requires the community backend to enforce the transmitted idempotency key.
- Deployed observability/operations sign-off and manual exact-artifact browser smoke remain required before promotion.

## [0.9.5] - 2026-10-12

- Version baseline, set with the community publish fix. Changes since 0.1.0 are listed under Unreleased until the next version bump.

## [0.1.0] - 2026-07-11

- Initial audited preproduction baseline.
