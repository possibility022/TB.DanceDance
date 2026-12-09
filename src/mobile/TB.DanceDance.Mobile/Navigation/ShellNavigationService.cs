using System.Diagnostics;
using Serilog;
using TB.DanceDance.Mobile.Library.Navigation;

namespace TB.DanceDance.Mobile.Navigation;

/// <summary>
/// <see cref="INavigationService"/> on top of the built-in MAUI <see cref="Shell"/>.
/// </summary>
/// <remarks>
/// Pages are created per navigation in their own DI scope and tracked by <see cref="PageLifecycle"/>.
/// Navigations started by the shell itself (back button, tab bar, flyout) are reconciled in
/// <see cref="OnShellNavigated"/>: pages that are no longer in the shell leave and their scopes are disposed.
/// </remarks>
public sealed class ShellNavigationService : INavigationService
{
    private static readonly TimeSpan NavigationDelay = TimeSpan.FromMilliseconds(60);

    private readonly IServiceProvider services;
    private readonly PageLifecycle lifecycle;
    private readonly Dictionary<Type, Type> pageTypes;
    private readonly HashSet<Page> pendingPages = [];
    private Shell? shell;
    private ShellItem? currentItem;
    private bool isNavigating;
    private bool isResettingItem;

    public ShellNavigationService(IServiceProvider services, PageLifecycle lifecycle, IEnumerable<PageRegistration> registrations)
    {
        this.services = services;
        this.lifecycle = lifecycle;
        pageTypes = registrations.ToDictionary(r => r.PageModelType, r => r.PageType);
    }

    /// <summary>
    /// Makes <paramref name="appShell"/> the navigation host: its <see cref="ShellContent"/>s with
    /// <see cref="ShellNavigation.PageTypeProperty"/> create their pages through this service, and the item
    /// showing <paramref name="rootPageType"/> is selected.
    /// </summary>
    public void Attach(Shell appShell, Type rootPageType)
    {
        foreach (var item in appShell.Items)
        foreach (var section in item.Items)
        foreach (var content in section.Items)
        {
            if (ShellNavigation.GetPageType(content) is { } pageType)
                content.ContentTemplate = new DataTemplate(() => CreatePage(pageType));
        }

        var (rootItem, rootSection, rootContent) = FindContent(appShell, rootPageType);
        rootSection.CurrentItem = rootContent;
        rootItem.CurrentItem = rootSection;
        appShell.CurrentItem = rootItem;
        currentItem = rootItem;
        shell = appShell;
    }

    public Task PushAsync<TPageModel>() where TPageModel : class
        => PushCoreAsync(typeof(TPageModel), static (_, _) => default, assertIntent: null);

    public Task PushAsync<TPageModel, TIntent>(TIntent intent) where TPageModel : class where TIntent : notnull
        => PushCoreAsync(
            typeof(TPageModel),
            (pageLifecycle, page) =>
            {
                pageLifecycle.SetAppearingIntent(page, intent);
                return pageLifecycle.EnterAsync(page, intent);
            },
            PageLifecycle.EnsureAcceptsIntent<TIntent>);

    public Task PopAsync() => RunExclusiveAsync(async currentShell =>
    {
        var pages = GetCurrentSectionPages(currentShell);
        if (pages.Count < 2)
            throw new InvalidOperationException("Cannot pop the root page.");

        await lifecycle.LeaveAsync(pages[^1]);
        await currentShell.Navigation.PopAsync();
    });

    public Task PopAsync<TIntent>(TIntent intent) where TIntent : notnull => RunExclusiveAsync(async currentShell =>
    {
        var pages = GetCurrentSectionPages(currentShell);
        if (pages.Count < 2)
            throw new InvalidOperationException("Cannot pop the root page.");

        var revealed = pages[^2];
        PageLifecycle.EnsureAcceptsIntent<TIntent>(lifecycle.GetModel(revealed));
        lifecycle.SetAppearingIntent(revealed, intent);

        await lifecycle.LeaveAsync(pages[^1]);
        await currentShell.Navigation.PopAsync();
    });

    public Task GoToRootAsync<TPageModel>() where TPageModel : class => RunExclusiveAsync(async currentShell =>
    {
        var pageType = GetPageType(typeof(TPageModel));
        var (item, section, content) = FindContent(currentShell, pageType);

        // Leave the pages of the item being left before the target appears; OnShellNavigated then
        // resets that item so its pages (and scopes) are recreated on the next visit.
        if (currentShell.CurrentItem is { } leftItem && leftItem != item)
        {
            foreach (var page in GetItemPages(leftItem).Reverse())
                await lifecycle.LeaveAsync(page);
        }

        section.CurrentItem = content;
        item.CurrentItem = section;
        currentShell.CurrentItem = item;
    });

    internal void OnShellNavigating(Shell sender, ShellNavigatingEventArgs args)
    {
        // Shell-initiated pops (system or toolbar back): send leaving before the revealed page appears.
        if (sender != shell
            || isResettingItem
            || args.Source is not (ShellNavigationSource.Pop or ShellNavigationSource.PopToRoot)
            || sender.Navigation.ModalStack.Count > 0)
            return;

        var pages = GetCurrentSectionPages(sender);
        var leaving = args.Source == ShellNavigationSource.Pop
            ? pages.Skip(Math.Max(1, pages.Count - 1))
            : pages.Skip(1);

        foreach (var page in leaving)
            Forget(lifecycle.LeaveAsync(page), page);
    }

    internal void OnShellNavigated(Shell sender, ShellNavigatedEventArgs args)
    {
        if (sender != shell)
            return;

        // Like Nalu, switching to another item (login page, tabs, upload status) drops the pages of the
        // item that was left: they are recreated, with new page models, on the next visit.
        var leftItem = currentItem;
        currentItem = sender.CurrentItem;
        if (leftItem is not null && leftItem != sender.CurrentItem)
            sender.Dispatcher.Dispatch(() => _ = ResetItemAsync(sender, leftItem));

        // Selecting a tab (tab bar or flyout) always shows its root page.
        if (args.Source is ShellNavigationSource.ShellSectionChanged or ShellNavigationSource.ShellItemChanged
            && sender.CurrentItem?.CurrentItem is { Stack.Count: > 1 } section)
        {
            sender.Dispatcher.Dispatch(async () =>
            {
                try
                {
                    await section.Navigation.PopToRootAsync(false);
                }
                catch (Exception ex)
                {
                    Log.Error(ex, "Could not reset the selected tab to its root page.");
                }
            });
        }

        _ = ReleaseRemovedPagesAsync(sender);
    }

    private Task PushCoreAsync(Type pageModelType, Func<PageLifecycle, Page, ValueTask> enter, Action<object?>? assertIntent)
        => RunExclusiveAsync(async currentShell =>
        {
            var page = CreatePage(GetPageType(pageModelType));
            pendingPages.Add(page);
            try
            {
                assertIntent?.Invoke(lifecycle.GetModel(page));
                await enter(lifecycle, page);
                await currentShell.Navigation.PushAsync(page);
            }
            catch
            {
                await ReleaseAsync(new[] { page });
                throw;
            }
            finally
            {
                pendingPages.Remove(page);
            }
        });

    private async Task RunExclusiveAsync(Func<Shell, Task> navigation)
    {
        if (isNavigating)
        {
            Log.Debug("Navigation ignored because another navigation is in progress.");
            return;
        }

        var currentShell = shell ?? throw new InvalidOperationException("No shell is attached to the navigation service.");
        isNavigating = true;
        try
        {
            // Same as Nalu's default: let the current layout pass (and touch feedback) finish first,
            // navigating while the platform lays out a page (e.g. from an appearing callback) fails.
            await Task.Delay(NavigationDelay);
            await navigation(currentShell);
        }
        finally
        {
            isNavigating = false;
        }
    }

    private Type GetPageType(Type pageModelType)
        => pageTypes.TryGetValue(pageModelType, out var pageType)
            ? pageType
            : throw new InvalidOperationException($"No page is registered for {pageModelType.FullName}.");

    private Page CreatePage(Type pageType)
    {
        var scope = services.CreateScope();
        try
        {
            var page = (Page)scope.ServiceProvider.GetRequiredService(pageType);
            lifecycle.Register(page, page.BindingContext, scope);
            page.Appearing += OnPageAppearing;
            page.Disappearing += OnPageDisappearing;
            return page;
        }
        catch
        {
            scope.Dispose();
            throw;
        }
    }

    private void OnPageAppearing(object? sender, EventArgs e)
    {
        if (sender is Page page)
            Forget(lifecycle.AppearAsync(page), page);
    }

    private void OnPageDisappearing(object? sender, EventArgs e)
    {
        if (sender is Page page)
            lifecycle.Disappear(page);
    }

    private async Task ResetItemAsync(Shell sender, ShellItem item)
    {
        if (sender.CurrentItem == item)
            return;

        isResettingItem = true;
        try
        {
            foreach (var section in item.Items.ToList())
            {
                if (section.Stack.Count > 1)
                    await section.Navigation.PopToRootAsync(false);

                foreach (var content in section.Items)
                {
                    if (((IShellContentController)content).Page is null
                        || ShellNavigation.GetPageType(content) is not { } pageType)
                        continue;

                    // A ShellContent caches the page built from its template; replacing the content page
                    // is the public way to drop it. The new page only appears on the next visit.
                    content.ContentTemplate = null;
                    content.Content = CreatePage(pageType);
                }
            }
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Could not reset pages of the shell item that was left.");
        }
        finally
        {
            isResettingItem = false;
        }

        await ReleaseRemovedPagesAsync(sender);
    }

    private static (ShellItem Item, ShellSection Section, ShellContent Content) FindContent(Shell sender, Type pageType)
    {
        foreach (var item in sender.Items)
        foreach (var section in item.Items)
        foreach (var content in section.Items)
        {
            if (ShellNavigation.GetPageType(content) == pageType)
                return (item, section, content);
        }

        throw new InvalidOperationException($"The shell has no content showing {pageType.FullName}.");
    }

    private static IEnumerable<Page> GetItemPages(ShellItem item)
    {
        foreach (var section in item.Items)
        {
            foreach (var content in section.Items)
            {
                if (((IShellContentController)content).Page is { } contentPage)
                    yield return contentPage;
            }

            foreach (var page in section.Stack)
            {
                if (page is not null)
                    yield return page;
            }
        }
    }

    private async Task ReleaseRemovedPagesAsync(Shell sender)
    {
        try
        {
            var alive = GetShellPages(sender).Concat(pendingPages);
            foreach (var page in await lifecycle.ReleaseAllExceptAsync(alive))
                OnReleased((Page)page);
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Could not release pages removed from navigation.");
        }
    }

    private async Task ReleaseAsync(IEnumerable<object> pages)
    {
        foreach (var page in await lifecycle.ReleaseAsync(pages))
            OnReleased((Page)page);
    }

    private void OnReleased(Page page)
    {
        page.Appearing -= OnPageAppearing;
        page.Disappearing -= OnPageDisappearing;
        page.DisconnectHandlers();
#if DEBUG
        ReportIfLeaked(page);
#endif
    }

    private static IEnumerable<Page> GetShellPages(Shell sender)
        => sender.Items.SelectMany(GetItemPages).Concat(sender.Navigation.ModalStack.OfType<Page>());

    /// <summary>Root page of the current tab followed by the pages pushed onto it.</summary>
    private static List<Page> GetCurrentSectionPages(Shell sender)
    {
        var section = sender.CurrentItem?.CurrentItem
                      ?? throw new InvalidOperationException("The shell has no current section.");

        var pages = new List<Page>();
        if (((IShellContentController)section.CurrentItem).Page is { } rootPage)
            pages.Add(rootPage);

        // Stack[0] stands for the root content and is null.
        pages.AddRange(section.Stack.Skip(1).OfType<Page>());
        return pages;
    }

    private static async void Forget(ValueTask task, Page page)
    {
        try
        {
            await task;
        }
        catch (Exception ex)
        {
            Log.Error(ex, "Navigation lifecycle callback of {Page} failed.", page.GetType().Name);
        }
    }

#if DEBUG
    /// <summary>Debug-only leak check (replaces Nalu's leak detector): warns when a released page survives a GC.</summary>
    private static void ReportIfLeaked(Page page)
    {
        if (!Debugger.IsAttached)
            return;

        var pageName = page.GetType().Name;
        var pageReference = new WeakReference(page);
        var modelReference = new WeakReference(page.BindingContext);
        page.Dispatcher.DispatchDelayed(TimeSpan.FromSeconds(3), () =>
        {
            GC.Collect();
            GC.WaitForPendingFinalizers();
            GC.Collect();
            if (pageReference.IsAlive || modelReference.IsAlive)
                Log.Warning("Possible memory leak: {Page} or its page model is still alive after leaving navigation.", pageName);
        });
    }
#endif
}
