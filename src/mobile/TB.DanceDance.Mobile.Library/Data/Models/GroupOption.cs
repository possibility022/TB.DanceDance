using TB.DanceDance.API.Contracts.Features.Groups.Model;

namespace TB.DanceDance.Mobile.Library.Data.Models;

/// <summary>A group to pick from. The label carries the season, because group names repeat between seasons.</summary>
public record GroupOption(Guid Id, string Label)
{
    public static GroupOption MapFromApiGroup(GroupModel group)
        => new(group.Id, $"{group.Name} ({group.SeasonStart.Year} - {group.SeasonEnd.Year})");
}
