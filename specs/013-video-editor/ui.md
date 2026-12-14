# Interface design: Video Editor

Uses Bulma and the app's existing look (light/dark follows Bulma variables). Only the preview stage is always black.
Words: *recording* (what the app stores), *edit* (the draft), *clip* (a piece in the edit). Never "project", "render", "codec" or "asset".

## Screens

### `/editor`: Edits
Title "Edits", button **New edit**, list of drafts (name, number of clips, length, last changed; *Open*, *Delete*). Empty state explains in one
sentence what the editor does. Note below: "Edits are stored in this browser only. They stay here, also after you sign out, until you
delete them." with **Delete all my edits** (asks first). An edit that can't be read is listed as "This edit can't be opened", with *Delete* only.

### `/editor/new?from=<blobId>`
Creates a draft with that recording and replaces itself with `/editor/:draftId`, so Back returns to the recording.

### `/editor/:draftId`: Editor

Desktop (≥ 1024 px): uses the full window width, fits the window height without page scroll.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ‹ Edits   [Name of the edit      ]  Saved      ↶ ↷  ?   [ Save video ]│
├───────────────────────────────────────────────┬──────────────────────┤
│                                               │ Clip                 │
│                 preview                       │  Speed, Mirror,      │
│                                               │  Sound, Framing,     │
│        ⏮  ◀▏ ▶ ▕▶        0:12.4 / 1:03.0      │  Captions            │
├───────────────────────────────────────────────┴──────────────────────┤
│ Split  Duplicate  ◀ Move ▶  Delete      + Add recording   − ▭ +  Fit  │
│ ruler ───┬─────┬─────┬─────                                          │
│ [██ clip 1 ██][██ clip 2 0.5x ⇋ ██][██ clip 3 ██]                    │
└──────────────────────────────────────────────────────────────────────┘
```

Phone: preview, transport, tool row (scrolls sideways), timeline, then the clip panel below as collapsible sections. *Save video* stays in reach.

## Timeline
- Clips fill their real length at the current zoom. Selected clip: 3 px outline in the link colour plus handles on both edges (≥ 24 px wide touch area).
- Clip shows thumbnails, name, and badges as text: "0.5x", "Mirrored", "Muted". Captions show as a thin labelled strip on the clip.
- Click/tap on a clip selects it and moves the playhead there. Click on the ruler, or dragging in it, moves the playhead.
- While an edge is dragged the preview shows that edge's frame, and the new length is displayed. The neighbours follow live.
- Reordering: drag a clip sideways, or the *Move* buttons. Never drag only.
- The playhead is a slider (`role="slider"`, value text = time); every trim handle is a slider named "Start of clip 2" / "End of clip 2".
  Arrow = one frame, Shift+Arrow or Page Up/Down = one second, Home/End = limits.
- The list of clips is a list of buttons with a spoken summary: "Clip 2 of 3, Promenada, 12.4 seconds, half speed, mirrored".
- Edits are announced in one polite live region: "Clip split", "Clip deleted. 2 clips left".
- The timeline scrolls inside itself; the page never scrolls sideways. It follows the playhead during playback.

## Clip panel
- **Speed**: buttons 0.25x 0.5x 0.75x 1x 1.5x 2x plus a number field. Hint: "The music keeps its pitch."
- **Mirror**: switch. "Flips left and right, as in a studio mirror."
- **Trim**: start and end as time fields, plus "Start at playhead" / "End at playhead".
- **Sound**: volume slider, mute.
- **Framing**: rotate button, zoom slider, two position sliders (only when zoomed in), *Reset*.
- **Captions**: list; *Add caption* at the playhead (default 3 s long); text, start, end, position, size, delete.
- With no clip selected: format and quality of the whole edit. These are also in the save dialog.

## Save dialog
1. Name (5–100), where to (same choices as Upload), quality, frame rate, format; shows length and estimated size. Buttons **Save to Dance Dance**, **Download only**.
2. Progress: "Creating video 42 %, about 1 min left", then "Uploading 80 %". *Cancel*. "Keep this tab open."
3. Done: "Saved. It is processed first and then appears in <place>." Links: *Go to my recordings* / *Download a copy* / *Keep editing*.
4. Failure: what happened, *Try again*, and *Download* when the file already exists.

## States
Loading source · cannot read this recording (remove it / try again) · no longer available · signed out (sign in again, draft is kept) ·
browser not supported (before editing: "Your browser can't create videos. Use a current Chrome, Edge, Firefox or Safari 26 on a computer.") ·
storage full (draft not saved, keep working).

## Entry points
- Player: **Edit** beside Rename/Delete, when `isOwner` and processed.
- Recording card in *My recordings*: **Edit**.
- Navigation, under *My recordings*: **Edits**.
