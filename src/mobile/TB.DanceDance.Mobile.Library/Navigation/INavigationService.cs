namespace TB.DanceDance.Mobile.Library.Navigation;

/// <summary>
/// Page-model driven navigation. Every push creates a new page and page model in their own DI scope,
/// which is disposed when the page leaves the navigation stack.
/// While a navigation is in progress further requests are ignored (protects against double taps).
/// </summary>
public interface INavigationService
{
    /// <summary>Pushes the page registered for <typeparamref name="TPageModel"/> onto the current tab.</summary>
    Task PushAsync<TPageModel>() where TPageModel : class;

    /// <summary>
    /// Pushes the page registered for <typeparamref name="TPageModel"/> and delivers <paramref name="intent"/>
    /// to <see cref="IEnteringAware{TIntent}"/> (before the push) and <see cref="IAppearingAware{TIntent}"/>.
    /// </summary>
    Task PushAsync<TPageModel, TIntent>(TIntent intent) where TPageModel : class where TIntent : notnull;

    /// <summary>Pops the current page.</summary>
    Task PopAsync();

    /// <summary>Pops the current page and delivers <paramref name="intent"/> to the revealed page's <see cref="IAppearingAware{TIntent}"/>.</summary>
    Task PopAsync<TIntent>(TIntent intent) where TIntent : notnull;

    /// <summary>
    /// Leaves every page and starts over with the page registered for <typeparamref name="TPageModel"/>
    /// as the only page (e.g. switching between the login page and the main tabs).
    /// </summary>
    Task GoToRootAsync<TPageModel>() where TPageModel : class;
}
