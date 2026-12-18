using TB.DanceDance.Mobile.Library.Navigation;

namespace TB.DanceDance.Mobile.Pages.WatchVideos;

public partial class WatchVideo : ContentPage
{
    private readonly INavigationService navigationService;
    private Window? subscribedWindow;

    public WatchVideo(WatchVideoPageModel model, INavigationService navigationService)
    {
        this.navigationService = navigationService;
        BindingContext = model;
        InitializeComponent();
    }

    protected override void OnAppearing()
    {
        base.OnAppearing();
        Player.ShouldKeepScreenOn = true;

        subscribedWindow = Window;
        if (subscribedWindow != null)
        {
            subscribedWindow.Stopped += OnWindowStopped;
            subscribedWindow.Deactivated += OnWindowDeactivated;
        }
    }

    protected override void OnDisappearing()
    {
        if (subscribedWindow != null)
        {
            subscribedWindow.Stopped -= OnWindowStopped;
            subscribedWindow.Deactivated -= OnWindowDeactivated;
            subscribedWindow = null;
        }

        Player.Stop();
        Player.ShouldKeepScreenOn = false;
        base.OnDisappearing();
    }

    // App switched away: stop playback and make sure that coming back does not start it again.
    private void OnWindowStopped(object? sender, EventArgs e) => PauseForBackground();

    private void OnWindowDeactivated(object? sender, EventArgs e) => PauseForBackground();

    private void PauseForBackground()
    {
        Player.ShouldAutoPlay = false;
        if (Player.CurrentState == CommunityToolkit.Maui.Core.MediaElementState.Playing)
            Player.Pause();
    }

    private async void OnBackClicked(object? sender, EventArgs e)
    {
        try
        {
            await navigationService.PopAsync();
        }
        catch (Exception ex)
        {
            Serilog.Log.Error(ex, "Could not go back from the video page.");
        }
    }
}
