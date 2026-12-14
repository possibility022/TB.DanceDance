# Research: Video Editor

Existing products were studied for ideas only. No editor, muxer or demuxer library is used.

## What others do

| Product | What we take from it | What we leave out |
|---|---|---|
| [OpenCut](https://www.mintlify.com/OpenCut-app/OpenCut/development/architecture) (open source, web) | One editor core that owns commands, undo/redo and playback | Server database, multi-track complexity, ffmpeg.wasm |
| [Omniclip](https://docsearch.algolia.com/mcp/docs/repo/omni-media/omniclip) (open source, web) | Rendering fully on the device with WebCodecs | Embeddable component kit |
| [FreeCut](https://github.com/fengmk2/freecut), [OpenReel](https://github.com/Augani/openreel-video) (open source, web) | Export in a worker, preview path separate from the export path | WebGPU effects, keyframe animation |
| [Clipchamp](https://support.microsoft.com/en-US/accessibility/clipchamp/use-a-screen-reader-to-explore-and-navigate-in-clipchamp-editor) (Microsoft, web) | Keyboard model: arrows move the playhead one frame, Home/End jump to the ends | Stock media, templates |
| Dance practice apps ([Dance Drill](https://apps.apple.com/gh/app/dancedrill/id6759819098), [Dance.io](https://apps.apple.com/us/app/id6748628387), [Shimmy](https://apps.apple.com/us/app/id6757161009)) | Mirror, slow motion with unchanged pitch and repeated sections are what dancers expect | AI scoring, side-by-side comparison (candidate for later) |

The product descriptions come from documentation and store listings; the apps were not tested.

## Decisions

### R1. Render in the browser, not in the converter
WebCodecs is available in Chrome/Edge 94+, Firefox 130+ desktop and Safari 26+
([caniuse](https://caniuse.com/webcodecs)). The finished file goes through the existing upload flow, so the API, database
and converter need no change. *Rejected:* a render job in the converter daemon (needs a new queue, API surface and
server CPU), and ffmpeg.wasm (a ~30 MB download, slow, and it needs cross-origin isolation headers).

### R2. Own container code: WebM in, MP4 in, WebM out
WebCodecs does not read or write files
([MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Using_the_WebCodecs_API)). The converter always
publishes VP9 WebM, so a small WebM reader covers production. The local seed data publishes a progressive H.264/AAC MP4
under the same endpoint, so a small MP4 reader is included too. Output is WebM with VP9 (VP8 fallback) and Opus.
*Rejected:* MP4 output. AAC encoding is missing in Firefox and in every desktop Linux browser
([MDN](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Codec_selection)).

### R3. Read only the bytes that are needed
Lesson recordings can be an hour long. The stream endpoint supports HTTP ranges, so the reader loads the index and then
only the clusters the clips use.

### R4. Preview with `<video>`, export with WebCodecs, one shared drawing function
`<video>` gives smooth playback, audio sync and pitch-preserving `playbackRate` for free. The export is frame-accurate.
Both call the same function to draw a frame, so the preview matches the result.

### R5. Back-pressure and frame lifetime
Check `encodeQueueSize`/`decodeQueueSize` before queueing more work, close every `VideoFrame`, and run per-frame work in a
worker ([Chrome](https://developer.chrome.com/docs/web-platform/best-practices/webcodecs)).

### R6. Keep the recorded date
The converter replaces a recording's date with the `creation_time` tag of the first *stream* that has one, or with "now".
The exported file therefore carries a Matroska tag `creation_time` aimed at the video track.

### R7. Only the owner can edit
The player hides downloading on purpose. Editing, and downloading the result, is limited to recordings where
`isOwner` is true, the same rule as rename, transfer and delete.
