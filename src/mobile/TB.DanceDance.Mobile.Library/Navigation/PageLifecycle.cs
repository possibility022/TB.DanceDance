using Serilog;

namespace TB.DanceDance.Mobile.Library.Navigation;

/// <summary>
/// Tracks the live pages, their page models and DI scopes, and dispatches the lifecycle callbacks.
/// UI-framework agnostic: pages are plain objects, so the rules can be unit-tested.
/// </summary>
/// <remarks>
/// Intent rules: on appearing, the intent-aware callback of the matching intent type replaces the
/// parameterless <see cref="IAppearingAware"/>; a model without such a callback gets the parameterless one.
/// Appearing is reported once per visibility (until <see cref="Disappear"/>), leaving at most once.
/// </remarks>
public sealed class PageLifecycle
{
    private readonly Dictionary<object, Entry> entries = new(ReferenceEqualityComparer.Instance);

    public IReadOnlyCollection<object> Pages => entries.Keys.ToArray();

    public bool IsTracked(object page) => entries.ContainsKey(page);

    public void Register(object page, object? model, IDisposable scope)
        => entries.Add(page, new Entry(model, scope));

    /// <summary>Throws when <paramref name="model"/> has no callback able to receive <typeparamref name="TIntent"/>.</summary>
    public static void EnsureAcceptsIntent<TIntent>(object? model)
    {
        if (model is IEnteringAware<TIntent> or IAppearingAware<TIntent>)
            return;

        var intentName = typeof(TIntent).FullName;
        throw new InvalidOperationException(
            $"{model?.GetType().FullName ?? "<null>"} must implement IEnteringAware<{intentName}> or IAppearingAware<{intentName}> to receive the intent.");
    }

    public object? GetModel(object page) => Get(page).Model;

    public ValueTask EnterAsync<TIntent>(object page, TIntent intent)
    {
        var model = Get(page).Model;
        Log.Debug("Entering {PageModel} with {Intent}", model?.GetType().Name, intent);
        return model is IEnteringAware<TIntent> aware ? aware.OnEnteringAsync(intent) : default;
    }

    /// <summary>Delivers <paramref name="intent"/> on the next appearing of <paramref name="page"/>.</summary>
    public void SetAppearingIntent<TIntent>(object page, TIntent intent)
        => Get(page).PendingAppearing = model => model switch
        {
            IAppearingAware<TIntent> aware => aware.OnAppearingAsync(intent),
            IAppearingAware plain => plain.OnAppearingAsync(),
            _ => default
        };

    public ValueTask AppearAsync(object page)
    {
        if (!entries.TryGetValue(page, out var entry) || entry.Appeared || entry.Left)
            return default;

        entry.Appeared = true;
        var pendingIntent = entry.PendingAppearing;
        Log.Debug("Appearing {PageModel}{WithIntent}", entry.Model?.GetType().Name, pendingIntent is null ? "" : " with intent");
        entry.PendingAppearing = null;

        if (pendingIntent is not null)
            return pendingIntent(entry.Model);

        return entry.Model is IAppearingAware aware ? aware.OnAppearingAsync() : default;
    }

    public void Disappear(object page)
    {
        if (entries.TryGetValue(page, out var entry))
            entry.Appeared = false;
    }

    public ValueTask LeaveAsync(object page)
    {
        if (!entries.TryGetValue(page, out var entry))
            return default;

        return entry.LeaveAsync();
    }

    /// <summary>
    /// Stops tracking <paramref name="pages"/>: sends leaving (if not sent yet) and disposes their DI scopes.
    /// Returns the pages that were tracked.
    /// </summary>
    public async Task<IReadOnlyList<object>> ReleaseAsync(IEnumerable<object> pages)
    {
        // Detach first so re-entrant navigation events cannot release the same page twice.
        var released = new List<(object Page, Entry Entry)>();
        foreach (var page in pages)
        {
            if (entries.Remove(page, out var entry))
                released.Add((page, entry));
        }

        foreach (var (page, entry) in released)
        {
            try
            {
                await entry.LeaveAsync();
            }
            catch (Exception ex)
            {
                Log.Error(ex, "Leaving {PageModel} failed.", entry.Model?.GetType().Name);
            }

            try
            {
                Log.Debug("Disposing scope of {Page}", page.GetType().Name);
                entry.Scope.Dispose();
            }
            catch (Exception ex)
            {
                Log.Error(ex, "Disposing the scope of {Page} failed.", page.GetType().Name);
            }
        }

        return released.Select(r => r.Page).ToArray();
    }

    /// <summary>Releases every tracked page that is not in <paramref name="alivePages"/>.</summary>
    public Task<IReadOnlyList<object>> ReleaseAllExceptAsync(IEnumerable<object> alivePages)
    {
        var alive = new HashSet<object>(alivePages, ReferenceEqualityComparer.Instance);
        return ReleaseAsync(entries.Keys.Where(page => !alive.Contains(page)).ToArray());
    }

    private Entry Get(object page)
        => entries.TryGetValue(page, out var entry)
            ? entry
            : throw new InvalidOperationException($"Page {page.GetType().FullName} is not tracked.");

    private sealed class Entry(object? model, IDisposable scope)
    {
        public object? Model { get; } = model;
        public IDisposable Scope { get; } = scope;
        public bool Appeared { get; set; }
        public bool Left { get; private set; }
        public Func<object?, ValueTask>? PendingAppearing { get; set; }

        public ValueTask LeaveAsync()
        {
            if (Left)
                return default;

            Left = true;
            Appeared = false;
            PendingAppearing = null;
            Log.Debug("Leaving {PageModel}", Model?.GetType().Name);
            return Model is ILeavingAware aware ? aware.OnLeavingAsync() : default;
        }
    }
}
