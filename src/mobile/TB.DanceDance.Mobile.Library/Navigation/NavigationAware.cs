namespace TB.DanceDance.Mobile.Library.Navigation;

/// <summary>
/// Invoked when the page appears and no navigation intent was delivered with it.
/// </summary>
public interface IAppearingAware
{
    ValueTask OnAppearingAsync();
}

/// <summary>
/// Invoked when the page appears together with a navigation intent (push with intent, or pop with a result).
/// When an intent is delivered, the parameterless <see cref="IAppearingAware"/> is not called.
/// </summary>
public interface IAppearingAware<in TIntent>
{
    ValueTask OnAppearingAsync(TIntent intent);
}

/// <summary>
/// Invoked before a page pushed with an intent is shown (awaited before the push animation).
/// </summary>
public interface IEnteringAware<in TIntent>
{
    ValueTask OnEnteringAsync(TIntent intent);
}

/// <summary>
/// Invoked once when the page is removed from navigation, before its DI scope is disposed.
/// </summary>
public interface ILeavingAware
{
    ValueTask OnLeavingAsync();
}
