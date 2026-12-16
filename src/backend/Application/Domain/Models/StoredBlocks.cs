namespace Domain.Models;

/// <summary>Which blocks of a block blob to list.</summary>
public enum BlockListFilter
{
    Committed,
    Uncommitted,
    All
}

/// <summary>One block of a block blob, as listed by blob storage.</summary>
public record StoredBlock(string Name, long Size);

/// <summary>
/// The blocks of a block blob. <see cref="ETag"/>, <see cref="LastModified"/> and
/// <see cref="ContentLength"/> describe the committed blob and are null while nothing is committed.
/// </summary>
public record StoredBlockList(
    IReadOnlyList<StoredBlock> Committed,
    IReadOnlyList<StoredBlock> Uncommitted,
    string? ETag,
    DateTimeOffset? LastModified,
    long? ContentLength);

/// <summary>What blob storage reports after a write. <see cref="ETag"/> is in header form (quoted).</summary>
public record BlobWriteResult(string? ETag, DateTimeOffset? LastModified);

/// <summary>Properties of a committed blob. <see cref="ETag"/> is in header form (quoted).</summary>
public record StoredBlobProperties(long ContentLength, string? ContentType, string? ETag, DateTimeOffset LastModified);
