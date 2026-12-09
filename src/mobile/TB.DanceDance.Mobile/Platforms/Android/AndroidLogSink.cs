using Serilog.Core;
using Serilog.Events;
using AndroidLog = Android.Util.Log;

namespace TB.DanceDance.Mobile;

/// <summary>
/// Minimal Serilog sink writing to logcat (replaces the abandoned Serilog.Sinks.Xamarin package).
/// </summary>
internal sealed class AndroidLogSink(string tag) : ILogEventSink
{
    public void Emit(LogEvent logEvent)
    {
        var message = logEvent.RenderMessage();
        if (logEvent.Exception is not null)
            message += Environment.NewLine + logEvent.Exception;

        switch (logEvent.Level)
        {
            case LogEventLevel.Verbose: AndroidLog.Verbose(tag, message); break;
            case LogEventLevel.Debug: AndroidLog.Debug(tag, message); break;
            case LogEventLevel.Information: AndroidLog.Info(tag, message); break;
            case LogEventLevel.Warning: AndroidLog.Warn(tag, message); break;
            default: AndroidLog.Error(tag, message); break;
        }
    }
}
