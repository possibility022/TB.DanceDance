import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiClient } from './api-client';
import {
  AnonymousShareInfoResponse,
  CreateAnonymousShareLinkRequest,
  CreatedAnonymousShareLinkResponse,
  ListAnonymousShareLinksResponse,
  PagedResponseOfAnonymousSharedVideo,
} from './api-models';

/** What an anonymous share link opens: a whole group or a whole event. */
export type AnonymousLinkTarget = 'group' | 'event';

const TARGET_PATHS: Record<AnonymousLinkTarget, string> = { group: 'groups', event: 'events' };

/**
 * Read-only links to all recordings of a group or an event, for people without an account.
 * Admins create, list and revoke them; anyone holding the token can view.
 */
@Injectable({ providedIn: 'root' })
export class AnonymousLinksService {
  private readonly api = inject(ApiClient);

  /** Admin: create a link. The response is the only one that carries the full url. */
  create(
    target: AnonymousLinkTarget,
    targetId: string,
    request: CreateAnonymousShareLinkRequest,
  ): Observable<CreatedAnonymousShareLinkResponse> {
    return this.api.post<CreatedAnonymousShareLinkResponse>(
      this.targetPath(target, targetId),
      request,
    );
  }

  /** Admin: all links of a group/event, regardless of who created each one. */
  list(target: AnonymousLinkTarget, targetId: string): Observable<ListAnonymousShareLinksResponse> {
    return this.api.get<ListAnonymousShareLinksResponse>(this.targetPath(target, targetId));
  }

  /** Admin: revoke a link by its id. */
  revoke(linkId: string): Observable<void> {
    return this.api.delete<void>(`/api/anonymous-links/${encodeURIComponent(linkId)}`);
  }

  /** Public: the name of the group/event behind a token. */
  getInfo(token: string): Observable<AnonymousShareInfoResponse> {
    return this.api.get<AnonymousShareInfoResponse>(this.viewPath(token));
  }

  /** Public: one page of the recordings behind a token, newest first. */
  listVideos(
    token: string,
    page: number,
    pageSize: number,
  ): Observable<PagedResponseOfAnonymousSharedVideo> {
    return this.api.get<PagedResponseOfAnonymousSharedVideo>(`${this.viewPath(token)}/videos`, {
      params: { page, pageSize },
    });
  }

  /** Public stream url of one recording; the token in the path authorizes it, no user token needed. */
  streamUrl(token: string, videoId: string): string {
    return this.api.url(`${this.viewPath(token)}/videos/${encodeURIComponent(videoId)}/stream`);
  }

  private targetPath(target: AnonymousLinkTarget, targetId: string): string {
    return `/api/${TARGET_PATHS[target]}/${encodeURIComponent(targetId)}/anonymous-links`;
  }

  private viewPath(token: string): string {
    return `/api/anonymous-links/view/${encodeURIComponent(token)}`;
  }
}
