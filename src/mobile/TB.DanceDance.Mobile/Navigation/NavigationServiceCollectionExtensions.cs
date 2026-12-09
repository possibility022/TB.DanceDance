using TB.DanceDance.Mobile.Library.Navigation;

namespace TB.DanceDance.Mobile.Navigation;

public sealed record PageRegistration(Type PageModelType, Type PageType);

public static class NavigationServiceCollectionExtensions
{
    public static IServiceCollection AddShellNavigation(this IServiceCollection services)
    {
        services.AddSingleton<PageLifecycle>();
        services.AddSingleton<ShellNavigationService>();
        services.AddSingleton<INavigationService>(sp => sp.GetRequiredService<ShellNavigationService>());
        return services;
    }

    /// <summary>
    /// Registers a page and its page model. Both are scoped: every page instance gets its own DI scope,
    /// disposed when the page leaves navigation.
    /// </summary>
    public static IServiceCollection AddPage<TPageModel, TPage>(this IServiceCollection services)
        where TPageModel : class
        where TPage : Page
    {
        services.AddScoped<TPageModel>();
        services.AddScoped<TPage>();
        services.AddSingleton(new PageRegistration(typeof(TPageModel), typeof(TPage)));
        return services;
    }
}
