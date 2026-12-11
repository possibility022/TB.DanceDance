using Google.Android.Material.BottomNavigation;
using Google.Android.Material.Navigation;
using Microsoft.Maui.Controls.Handlers;
using Microsoft.Maui.Controls.Platform.Compatibility;

namespace TB.DanceDance.Mobile;

/// <summary>
/// Shows the bottom tab bar with icons only (tab titles are still used by the flyout and accessibility).
/// </summary>
internal sealed class AppShellHandler : ShellHandler
{
    protected override IShellBottomNavViewAppearanceTracker CreateBottomNavViewAppearanceTracker(ShellItem shellItem)
        => new IconOnlyBottomNavViewAppearanceTracker(this, shellItem);

    private sealed class IconOnlyBottomNavViewAppearanceTracker(IShellContext shellContext, ShellItem shellItem)
        : ShellBottomNavViewAppearanceTracker(shellContext, shellItem)
    {
        public override void SetAppearance(BottomNavigationView bottomView, IShellAppearanceElement appearance)
        {
            base.SetAppearance(bottomView, appearance);
            bottomView.LabelVisibilityMode = NavigationBarView.LabelVisibilityUnlabeled;
        }

        public override void ResetAppearance(BottomNavigationView bottomView)
        {
            base.ResetAppearance(bottomView);
            bottomView.LabelVisibilityMode = NavigationBarView.LabelVisibilityUnlabeled;
        }
    }
}
