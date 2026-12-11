namespace TB.DanceDance.Mobile.Navigation;

/// <summary>
/// Attached property naming the page a <see cref="ShellContent"/> shows. The page is created through
/// <see cref="ShellNavigationService"/> so it gets its own DI scope and lifecycle callbacks.
/// </summary>
public static class ShellNavigation
{
    public static readonly BindableProperty PageTypeProperty = BindableProperty.CreateAttached(
        "PageType", typeof(Type), typeof(ShellNavigation), null);

    public static Type? GetPageType(BindableObject view) => (Type?)view.GetValue(PageTypeProperty);

    public static void SetPageType(BindableObject view, Type? value) => view.SetValue(PageTypeProperty, value);
}
