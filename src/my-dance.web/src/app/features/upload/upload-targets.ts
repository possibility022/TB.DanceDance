import { Observable, map } from 'rxjs';

import { AccessService } from '../../core/api/access.service';
import { SharingWithType } from '../../core/api/api-models';

/** A place the user may upload recordings to. */
export interface UploadTarget {
  /** 'private', 'g:<groupId>' or 'e:<eventId>'. */
  readonly key: string;
  readonly label: string;
  readonly type: SharingWithType;
  /** Group or event id. Missing for the private library. */
  readonly sharedWith?: string;
}

export const PRIVATE_TARGET: UploadTarget = {
  key: 'private',
  label: 'Private library',
  type: SharingWithType.Private,
};

/** The private library first, then the user's groups and events. */
export function loadUploadTargets(access: AccessService): Observable<readonly UploadTarget[]> {
  return access.getMyAccess().pipe(
    map(({ assigned }) => [
      PRIVATE_TARGET,
      ...(assigned?.groups ?? []).map((group) => ({
        key: `g:${group.id}`,
        label: `Group: ${group.name}`,
        type: SharingWithType.Group,
        sharedWith: group.id ?? '',
      })),
      ...(assigned?.events ?? []).map((event) => ({
        key: `e:${event.id}`,
        label: `Event: ${event.name}`,
        type: SharingWithType.Event,
        sharedWith: event.id ?? '',
      })),
    ]),
  );
}
