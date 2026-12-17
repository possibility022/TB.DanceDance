# Feature Note: Anonymous Share Links for a Group or an Event

**Feature Branch**: `feature/anonymous-share-links`

**Created**: 2026-12-15

**Status**: Implemented

A short note rather than a full spec. Group admins and event owners can hand out a read-only
link to **all recordings of the group/event** that works without signing in, for example for
parents or guests. Not to be confused with [single-video shared links](../003-competition-grouping/)
(`/shared/:linkId`, one video or competition, with comment options) or
[invite links](../012-invite-links/spec.md) (`/invite/:linkId`, single use, makes a signed-in user a
member).

## Rules

- **Who manages links**: any current admin of the group (`GroupsAdmins`), or the event's owner
  (`Event.Owner`), the same people who manage invite links. Group members, event participants
  and anyone else get 403. Listing and revoking don't depend on who created the link.
- **Validity**: 1 to 365 days, default 30. The server rejects anything else (400) and a database
  check constraint caps `ExpireAt` at `CreatedAt + 8760 hours`. 30 days covers the usual "share this
  month's classes / this event" case; a forwarded link doesn't stay open for long, and a new link
  is one click away.
- **Revocation**: an admin can revoke a link at any time; it stops working at once. Revoked and
  expired links stay listed with their status.
- **Token**: 32 bytes from a cryptographic RNG, Base64url (43 characters) in the URL
  `/view/{token}`. Only its SHA-256 is stored (`TokenHash`, unique), so the full URL is shown only
  in the create response; the list shows name, status, dates and creator, never the URL.
- **What a visitor gets**: the group/event name and the link's expiry; a paged list of the
  converted recordings shared with that group/event (name, recording date, duration, short-lived
  thumbnail URL); streaming of those recordings only. No owner or member data, no blob ids, no
  comments, no editing. There is no join-date cut-off: the link stands for the group as a whole.
- **Throttling**: the anonymous endpoints use FastEndpoints `Throttle` per client
  (X-Forwarded-For, else remote IP): 60 info, 120 list and 600 stream requests a minute.

## API

| Method | Route | Who |
|---|---|---|
| POST / GET | `api/groups/{groupId}/anonymous-links` | group admins |
| POST / GET | `api/events/{eventId}/anonymous-links` | event owner |
| DELETE | `api/anonymous-links/{linkId}` | admins of the link's group / event owner |
| GET | `api/anonymous-links/view/{token}` | anyone |
| GET | `api/anonymous-links/view/{token}/videos?page=&pageSize=` | anyone |
| GET | `api/anonymous-links/view/{token}/videos/{videoId}/stream` | anyone |

Data: table `access.AnonymousShareLinks` (migration `AddAnonymousShareLinks`).

## Web app

- Group management (`/groups/:groupId/manage`) and event management (`/events/:eventId/manage`)
  have a "Links for people without an account" section: choose the validity and an optional
  name, create, copy the link (or a ready-to-send message), revoke.
- `/view/:token` is a public, lazily loaded page without guards: recordings list with thumbnails
  and a player. The page asks search engines not to index it, and thumbnails are loaded with
  `referrerpolicy="no-referrer"`.
