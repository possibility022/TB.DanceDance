using TB.DanceDance.API.Contracts.Features.Groups.Model;

namespace TB.DanceDance.Mobile.Library.Data.Models;

/// <summary>A group to pick from. The label carries the season, because group names repeat between seasons.</summary>
public record GroupOption(Guid Id, string Label)
{
    public static GroupOption MapFromApiGroup(GroupModel group)
        => new(group.Id, FormatSeason(group) is { } season ? $"{group.Name} ({season})" : group.Name);

    /// <summary>The season years, or null for a group saved without season dates (they arrive as year 1).</summary>
    public static string? FormatSeason(GroupModel group)
        => group.SeasonStart.Year <= 1 || group.SeasonEnd.Year <= 1
            ? null
            : $"{group.SeasonStart.Year} - {group.SeasonEnd.Year}";
}
