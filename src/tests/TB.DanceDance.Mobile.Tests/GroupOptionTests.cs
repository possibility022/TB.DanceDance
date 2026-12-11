using TB.DanceDance.API.Contracts.Features.Groups.Model;
using TB.DanceDance.Mobile.Library.Data.Models;

namespace TB.DanceDance.Mobile.Tests;

public class GroupOptionTests
{
    [Fact]
    public void LabelShowsTheSeasonNextToTheName()
    {
        var group = new GroupModel
        {
            Id = Guid.NewGuid(),
            Name = "Wtorek 19:00",
            SeasonStart = new DateTime(2025, 9, 1),
            SeasonEnd = new DateTime(2026, 6, 30)
        };

        var option = GroupOption.MapFromApiGroup(group);

        Assert.Equal(group.Id, option.Id);
        Assert.Equal("Wtorek 19:00 (2025 - 2026)", option.Label);
    }

    [Fact]
    public void LabelIsJustTheNameWhenTheGroupHasNoSeason()
    {
        var group = new GroupModel { Id = Guid.NewGuid(), Name = "Wtorek 19:00" };

        Assert.Equal("Wtorek 19:00", GroupOption.MapFromApiGroup(group).Label);
    }
}
