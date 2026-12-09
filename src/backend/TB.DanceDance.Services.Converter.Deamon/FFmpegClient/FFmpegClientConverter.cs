using FFMpegCore;
using Serilog;

namespace TB.DanceDance.Services.Converter.Deamon.FFmpegClient;
internal class FFmpegClientConverter : IFFmpegClientConverter
{
    public async Task ConvertAsync(string input, string output)
    {
        var args = FFMpegArguments
            .FromFileInput(input)
            .OutputToFile(output, overwrite: false, addArguments: options => options
                .WithVideoCodec("libvpx-vp9")
                .WithVideoBitrate(2000)
                .ForceFormat("webm"))
            .WithLogLevel(FFMpegCore.Enums.FFMpegLogLevel.Info)
            // ffmpeg writes all of its logging (banner, stream info, progress) to stderr, so this
            // is not an error channel. A failed run throws FFMpegProcessException instead.
            .NotifyOnStandardError(m =>
            {
                if (!string.IsNullOrEmpty(m) && !m.StartsWith("frame="))
                    Log.Information("ffmpeg: {Line}", m);
            })
            .NotifyOnProgress(d => Log.Verbose("Progress: {0}", d))
            .NotifyOnStandardOutput(m => Log.Information(m));

        await args.ProcessAsynchronously();
    }

    public async Task<(DateTime, TimeSpan)?> GetInfoAsync(string input)
    {
        var res = await FFProbe.AnalyseAsync(input);

        DateTime? creationTime = null;

        foreach (var video in res.VideoStreams)
        {
            creationTime = GetCreationTime(video.Tags);
            if (creationTime != null)
                return (creationTime.Value, res.Duration);
        }

        foreach (var audio in res.AudioStreams)
        {
            creationTime = GetCreationTime(audio.Tags);
            if (creationTime != null)
                return (creationTime.Value, res.Duration);
        }

        Log.Warning("Default creation date.");
        return (DateTime.Now, res.Duration);
    }

    public async Task GenerateThumbnailAsync(string input, string output)
    {
        var args = FFMpegArguments
            .FromFileInput(input)
            .OutputToFile(output, overwrite: true, addArguments: options => options
                .WithFrameCount(1)
                // Scale to a 480px-wide thumbnail, preserving aspect ratio (-1 derives the height).
                .WithCustomArgument("-vf scale=480:-1")
                .WithStartTime(TimeSpan.FromSeconds(3)));

        await args.ProcessAsynchronously();
    }

    private DateTime? GetCreationTime(IReadOnlyDictionary<string, string>? tags)
    {
        if (tags == null)
            return null;

        if (tags.TryGetValue("creation_time", out var creationTime))
            return DateTime.Parse(creationTime);
        return null;
    }
}
