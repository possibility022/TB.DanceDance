# Feature Specification: Video Editor

**Branch**: `feature/video-editor` | **Created**: 2026-12-11 | **Status**: In progress

**Input**: "A video editor, for now only in the web browser (Angular)."

## Purpose

People record whole lessons and then need the two minutes that matter: the instructor's demo, slowed down and mirrored, with
the name of the step on screen. Today they must download, use another app and upload again. The editor does this inside
Dance Dance and saves the result as a new recording.

## User stories

### US1 (P1): Cut a recording
An owner opens one of their recordings in the editor, removes what is not needed and saves the rest as a new recording.

1. **Given** an owned, processed recording, **when** they choose *Edit*, **then** the editor opens with it as one clip.
2. **Given** a clip, **when** they drag an edge, type a start/end time, or split and delete a part, **then** the timeline closes
   the gap and the preview follows.
3. **Given** an edit, **when** they save it, **then** a new recording appears and the original is unchanged.

### US2 (P1): Practice version
1. **Given** a clip, **when** they mirror it, **then** preview and result are flipped left-right, and captions stay readable.
2. **Given** a clip, **when** they set speed from 0.25x to 2x, **then** its length changes and the music keeps its pitch.
3. **Given** a clip, **when** they duplicate it, **then** the copy follows it and can have its own speed and mirroring.

### US3 (P2): Combine recordings
An owner adds more of their recordings, reorders the clips and chooses a picture format (16:9, 9:16, 1:1).

### US4 (P2): Captions and framing
An owner adds captions to a clip, rotates a sideways recording by 90°, zooms in on a couple, and changes or mutes the sound.

### US5 (P2): Come back later
A draft is stored in the browser as they work. Reloading or returning later continues where they stopped.

## Functional requirements

**Access**
- **FR-001** Only recordings with `isOwner` and finished processing can be opened or added.
- **FR-002** Originals are never modified.

**Timeline**
- **FR-010** One video track, clips in order, no gaps. Clips can be trimmed, split at the playhead, duplicated, reordered and deleted.
- **FR-011** A clip is at least 0.1 s of source. Trimming never goes outside the source.
- **FR-012** Clip length comes from the media file, not from the duration stored in the database.
- **FR-013** Every edit can be undone and redone (at least 100 steps). A drag counts as one step.
- **FR-014** Timeline zoom, from the whole edit in view to single frames. Thumbnails on clips.

**Clip settings**
- **FR-020** Speed 0.25x–2x with unchanged pitch. Volume 0–100 % and mute. Mirror. Rotation in 90° steps. Zoom 1x–4x with position.
- **FR-021** Captions belong to a clip and keep their place in its footage when the clip is moved, trimmed, slowed or split. Text (max 200
  characters), start/end, position (top/middle/bottom), size (S/M/L). Never mirrored, rotated or zoomed.

**Output**
- **FR-030** Format 16:9, 9:16, 1:1 or 4:3. Uncovered area is black. Quality 720p or 1080p; 30 or 60 fps.
- **FR-031** Export runs in the browser, off the main thread, shows progress and remaining time, and can be cancelled.
- **FR-032** The result can be saved to the private library or to a group/event the user may upload to, or downloaded.
- **FR-033** Name 5–100 characters (API rule). The new recording keeps the recorded date of its first clip's source.
- **FR-034** Leaving the page during export or upload asks for confirmation.
- **FR-035** If upload fails, the rendered file is kept and the upload can be retried or the file downloaded.
- **FR-036** Audio and video stay in sync over the whole result: within 40 ms at speeds of 0.5x and faster, within 60 ms at 0.25x
  (about 15 ms of the original footage). Holding slow sound tighter than that would make low notes waver.

**Drafts**
- **FR-040** Changes are saved automatically in this browser, per signed-in user, within 2 s. Drafts can be listed, resumed and deleted.
- **FR-041** A draft whose source was deleted opens with a clear message and can drop the affected clips.

**Support and errors**
- **FR-050** If the browser cannot export, the page says so before any editing is done and names browsers that can.
- **FR-051** Unreadable sources, lost network and expired sessions give a message with a next step.

**Accessibility and devices**
- **FR-060** WCAG AA and AXE clean. Everything works from the keyboard; nothing requires dragging.
- **FR-061** Usable from 360 px width with touch.
- **FR-062** Shortcuts: Space play/pause, ←/→ one frame, Shift+←/→ one second, Home/End, S split, Delete, Ctrl/Cmd+D duplicate,
  Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo, `?` help. Inactive while typing in a field.

## Success criteria

- **SC-001** Trimming a recording and starting the save takes under one minute for a first-time user.
- **SC-002** Exported length is within one frame of the timeline length.
- **SC-003** Exporting a short clip from a long recording does not download the whole recording.
- **SC-004** The result passes through the existing converter and plays in the existing player, with no backend change.

## Out of scope for now

Mobile app; importing local files or music; transitions; several video tracks and side-by-side comparison; drafts shared between
devices; MP4 output; editing recordings owned by someone else.
