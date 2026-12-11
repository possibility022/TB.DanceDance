# Implementation Plan: Video Editor

**Spec**: [spec.md](./spec.md) | **Research**: [research.md](./research.md)

## Approach

Frontend only, in `src/my-dance.web/src/app/features/editor/`, lazy-loaded at `/editor` (drafts) and `/editor/:draftId`.
No new npm dependency. No backend change.

```
model/     project types, pure edit operations, undo history, time mapping
media/     byte source (HTTP ranges), WebM and MP4 readers, WebM writer
audio/     resampling, pitch-preserving time stretch, mixing
render/    draws one output frame; shared by preview and export
export/    worker, pipeline, main-thread service
preview/   <video>-based playback engine and timeline thumbnails
drafts/    IndexedDB storage
ui/        page, timeline, inspector, dialogs
```

`model/`, `media/`, `audio/` and `render/` are plain TypeScript without Angular, so they run in the worker and in unit tests.

## Contracts

`model/project.ts` and `media/media-types.ts` are the fixed contracts between the parts.

- Time is in **seconds** in the model and in **integer microseconds** in media code.
- All edit operations are pure: `(project, ...args) => project`, and return the same reference when nothing changes.
- A `VideoFrame` or `AudioData` is closed by whoever consumes it, on every path.

## Constitution check

- **Layering**: HTTP goes through services in `core/api`. The byte source uses `fetch` with a token callback, because it needs ranges and runs in a worker.
- **Tests**: unit tests (Vitest) for all plain TypeScript; container code also against files produced by the converter's ffmpeg settings;
  a real-browser check of export through the full local stack.
- **Simplicity**: no plugin system, no effect graph, one track.
- **Security**: owner-only (FR-001); tokens are never stored in drafts.
