using TB.DanceDance.Mobile.Library.Navigation;

namespace TB.DanceDance.Mobile.Tests.Navigation;

public class PageLifecycleTests
{
    private abstract record BaseIntent;
    private sealed record DerivedIntent(int Value) : BaseIntent;
    private sealed record OtherIntent;

    private sealed class Model :
        IAppearingAware,
        IAppearingAware<OtherIntent>,
        IEnteringAware<BaseIntent>,
        ILeavingAware
    {
        public List<string> Calls { get; } = [];

        public ValueTask OnAppearingAsync()
        {
            Calls.Add("appearing");
            return default;
        }

        public ValueTask OnAppearingAsync(OtherIntent intent)
        {
            Calls.Add("appearing:other");
            return default;
        }

        public ValueTask OnEnteringAsync(BaseIntent intent)
        {
            Calls.Add($"entering:{intent}");
            return default;
        }

        public ValueTask OnLeavingAsync()
        {
            Calls.Add("leaving");
            return default;
        }
    }

    private sealed class Scope : IDisposable
    {
        public int DisposeCount { get; private set; }
        public void Dispose() => DisposeCount++;
    }

    private static (PageLifecycle Lifecycle, object Page, Model Model, Scope Scope) Create()
    {
        var lifecycle = new PageLifecycle();
        var page = new object();
        var model = new Model();
        var scope = new Scope();
        lifecycle.Register(page, model, scope);
        return (lifecycle, page, model, scope);
    }

    [Fact]
    public async Task AppearingWithoutIntentCallsParameterlessCallbackOncePerVisibility()
    {
        var (lifecycle, page, model, _) = Create();

        await lifecycle.AppearAsync(page);
        await lifecycle.AppearAsync(page);
        lifecycle.Disappear(page);
        await lifecycle.AppearAsync(page);

        Assert.Equal(["appearing", "appearing"], model.Calls);
    }

    [Fact]
    public async Task EnteringIntentIsDeliveredToContravariantCallback()
    {
        var (lifecycle, page, model, _) = Create();

        await lifecycle.EnterAsync(page, new DerivedIntent(1));

        Assert.Equal(["entering:DerivedIntent { Value = 1 }"], model.Calls);
    }

    [Fact]
    public async Task IntentOnAppearingReplacesParameterlessCallbackAndIsConsumedOnce()
    {
        var (lifecycle, page, model, _) = Create();

        lifecycle.SetAppearingIntent(page, new OtherIntent());
        await lifecycle.AppearAsync(page);
        lifecycle.Disappear(page);
        await lifecycle.AppearAsync(page);

        Assert.Equal(["appearing:other", "appearing"], model.Calls);
    }

    [Fact]
    public async Task IntentWithoutAppearingCallbackFallsBackToParameterlessAppearing()
    {
        // A page pushed with an intent it only handles on entering still loads its data on appearing
        // (the upload page loads the groups this way).
        var (lifecycle, page, model, _) = Create();

        lifecycle.SetAppearingIntent(page, new DerivedIntent(2));
        await lifecycle.EnterAsync(page, new DerivedIntent(2));
        await lifecycle.AppearAsync(page);

        Assert.Equal(["entering:DerivedIntent { Value = 2 }", "appearing"], model.Calls);
    }

    [Fact]
    public void EnsureAcceptsIntentThrowsForUnhandledIntent()
    {
        PageLifecycle.EnsureAcceptsIntent<DerivedIntent>(new Model());
        PageLifecycle.EnsureAcceptsIntent<OtherIntent>(new Model());

        Assert.Throws<InvalidOperationException>(() => PageLifecycle.EnsureAcceptsIntent<string>(new Model()));
    }

    [Fact]
    public async Task LeavingIsSentOnceAndStopsAppearing()
    {
        var (lifecycle, page, model, _) = Create();

        await lifecycle.LeaveAsync(page);
        await lifecycle.LeaveAsync(page);
        await lifecycle.AppearAsync(page);

        Assert.Equal(["leaving"], model.Calls);
    }

    [Fact]
    public async Task ReleaseSendsLeavingOnceAndDisposesScope()
    {
        var (lifecycle, page, model, scope) = Create();

        await lifecycle.LeaveAsync(page);
        var released = await lifecycle.ReleaseAsync([page]);
        var releasedAgain = await lifecycle.ReleaseAsync([page]);

        Assert.Same(page, Assert.Single(released));
        Assert.Empty(releasedAgain);
        Assert.Equal(["leaving"], model.Calls);
        Assert.Equal(1, scope.DisposeCount);
        Assert.False(lifecycle.IsTracked(page));
    }

    [Fact]
    public async Task ReleaseAllExceptKeepsAlivePages()
    {
        var lifecycle = new PageLifecycle();
        var alivePage = new object();
        var removedPage = new object();
        var aliveModel = new Model();
        var removedModel = new Model();
        var aliveScope = new Scope();
        var removedScope = new Scope();
        lifecycle.Register(alivePage, aliveModel, aliveScope);
        lifecycle.Register(removedPage, removedModel, removedScope);

        var released = await lifecycle.ReleaseAllExceptAsync([alivePage]);

        Assert.Same(removedPage, Assert.Single(released));
        Assert.Equal(["leaving"], removedModel.Calls);
        Assert.Empty(aliveModel.Calls);
        Assert.Equal(1, removedScope.DisposeCount);
        Assert.Equal(0, aliveScope.DisposeCount);
        Assert.True(lifecycle.IsTracked(alivePage));
    }

    [Fact]
    public async Task ReleaseDisposesScopeEvenWhenLeavingThrows()
    {
        var lifecycle = new PageLifecycle();
        var page = new object();
        var scope = new Scope();
        lifecycle.Register(page, new ThrowingModel(), scope);

        await lifecycle.ReleaseAsync([page]);

        Assert.Equal(1, scope.DisposeCount);
    }

    private sealed class ThrowingModel : ILeavingAware
    {
        public ValueTask OnLeavingAsync() => throw new InvalidOperationException("boom");
    }
}
