namespace Domain.Exceptions;

/// <summary>
/// Blob storage refused a request. Carries the HTTP status and storage error code (e.g. 404
/// <c>BlobNotFound</c>, 400 <c>InvalidBlockList</c>) so callers can act on them, or pass them on.
/// </summary>
public class BlobStorageException : Exception
{
    public BlobStorageException(int status, string? errorCode, string message, Exception? innerException = null)
        : base(message, innerException)
    {
        Status = status;
        ErrorCode = errorCode;
    }

    public int Status { get; }
    public string? ErrorCode { get; }
}
