namespace Application.Features.AnonymousSharing.Endpoints;

/// <summary>
/// Per-client request limits of the anonymous endpoints (FastEndpoints <c>Throttle</c>; a client is
/// told apart by its X-Forwarded-For header, else its remote IP). Tokens can't be guessed anyway;
/// these limits only curb scripted abuse. The stream limit is higher because a video element sends
/// a new range request for every seek.
/// </summary>
internal static class AnonymousSharingThrottle
{
    public const double WindowSeconds = 60;

    public const int InfoRequests = 60;
    public const int VideoListRequests = 120;
    public const int StreamRequests = 600;
}
