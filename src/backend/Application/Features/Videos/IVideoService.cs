using Application.Features.Videos.Endpoints.Videos;
using Domain.Entities;
using Domain.Models;
using TB.DanceDance.API.Contracts.Features.Videos;

namespace Application.Features.Videos;

/// <summary>
/// Outcome of an owner-only video delete, mapped by the endpoint to 204 / 403 / 404.
/// </summary>
public enum DeleteVideoResult
{
    /// <summary>No video exists with the given id.</summary>
    NotFound,
    /// <summary>The video exists but the requesting user is not its uploader.</summary>
    Forbidden,
    /// <summary>The video, its related rows and blobs were removed.</summary>
    Deleted,
    /// <summary>The video was transferred to its current owner less than
    /// <see cref="Domain.Entities.VideoTransfer.RollbackWindowDays"/> days ago and is still within
    /// the original sender's rollback window.</summary>
    RollbackPending
}

/// <summary>
/// Outcome of asking for a new upload URL to resume an interrupted upload, mapped by the endpoint
/// to 200 / 403 / 404 / 409.
/// </summary>
public enum RefreshUploadUrlStatus
{
    /// <summary>A new upload SAS for the video's source blob was issued.</summary>
    Issued,
    /// <summary>No video with this id, or the user can't see it (existence is not revealed).</summary>
    NotFound,
    /// <summary>The user can see the video but did not upload it.</summary>
    Forbidden,
    /// <summary>The video is already converted, so its upload is finished.</summary>
    AlreadyConverted
}

public record RefreshUploadUrlResult(RefreshUploadUrlStatus Status, UploadContext? Upload = null);

public interface IVideoService
{
    Task<Stream> OpenStream(string blobName, CancellationToken cancellationToken);

    /// <summary>
    /// Returns the video blob's Content-Type, falling back to "video/webm" when the
    /// stored type is missing or the Azure default (covers blobs uploaded before
    /// Content-Type was set on upload).
    /// </summary>
    Task<string> GetContentType(string blobName, CancellationToken cancellationToken);
    Task<Video?> GetVideoByBlobAsync(string userId, string blobId, CancellationToken cancellationToken);
    Task<bool> RenameVideoAsync(Guid guid, string newName, CancellationToken cancellationToken);
    Task<UploadContext> GetSharingLink(string userId, string name, string fileName, SharingWithType sharingWithType,
        Guid? sharedWith, CancellationToken cancellationToken);

    /// <summary>
    /// Issues a new upload SAS for the source blob of an existing video, so its uploader can resume an
    /// interrupted upload. Only the user who uploaded the video gets one, and only while the video is
    /// not converted yet.
    /// </summary>
    Task<RefreshUploadUrlResult> GetUploadLinkToResumeAsync(Guid videoId, string userId, CancellationToken cancellationToken);

    /// <summary>
    /// Updates the comment visibility setting for a video. Only the video owner can update this setting.
    /// </summary>
    /// <param name="videoId">The video ID</param>
    /// <param name="userId">The ID of the user making the update (must be video owner)</param>
    /// <param name="commentVisibility">The new comment visibility setting</param>
    /// <param name="cancellationToken">Cancellation token</param>
    /// <returns>True if updated successfully, false if not found or unauthorized</returns>
    Task<bool> UpdateCommentVisibilityAsync(Guid videoId, string userId, CommentVisibility commentVisibility, CancellationToken cancellationToken);

    /// <summary>
    /// Permanently deletes a video the user owns: the <see cref="Video"/> row (cascading to its
    /// <c>SharedWith</c>, <c>Comment</c>, <c>SharedLink</c> and <c>VideoMetadata</c> rows) and all three
    /// associated blobs (source, converted and thumbnail). Only the uploader may delete.
    /// </summary>
    /// <param name="videoId">The video ID.</param>
    /// <param name="userId">The ID of the user requesting the delete (must be the uploader).</param>
    /// <param name="cancellationToken">Cancellation token.</param>
    /// <returns>The delete outcome (deleted, forbidden, not found, or rollback-pending).</returns>
    Task<DeleteVideoResult> DeleteVideoAsync(Guid videoId, string userId, CancellationToken cancellationToken);
}