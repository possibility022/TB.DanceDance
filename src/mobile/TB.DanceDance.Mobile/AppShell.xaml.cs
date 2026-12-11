using TB.DanceDance.Mobile.Navigation;

namespace TB.DanceDance.Mobile;

public partial class AppShell : Shell
{
    private readonly ShellNavigationService navigationService;

    public AppShell(ShellNavigationService navigationService, Type rootPageType)
    {
        this.navigationService = navigationService;
        InitializeComponent();
        navigationService.Attach(this, rootPageType);
    }

    protected override void OnNavigating(ShellNavigatingEventArgs args)
    {
        base.OnNavigating(args);
        navigationService.OnShellNavigating(this, args);
    }

    protected override void OnNavigated(ShellNavigatedEventArgs args)
    {
        base.OnNavigated(args);
        navigationService.OnShellNavigated(this, args);
    }
}
