using Application.Extensions;
using FastEndpoints;
using FluentValidation;
using TB.DanceDance.API.Contracts.Features.Groups;

namespace Application.Features.Groups.Endpoints;

public class UpdateGroupValidator : Validator<UpdateGroupRequest>
{
    public UpdateGroupValidator()
    {
        RuleFor(x => x.Name)
            .NotEmpty().WithMessage("Group name is required.")
            .MinimumLength(3).WithMessage("Group name must be at least 3 characters long.");

        RuleFor(x => x.SeasonStart)
            .NotEmpty().WithMessage("Season start is required.");

        RuleFor(x => x.SeasonEnd)
            .NotEmpty().WithMessage("Season end is required.");

        RuleFor(x => x)
            .Must(x => x.SeasonStart <= x.SeasonEnd)
            .WithMessage("Season start must be on or before season end.");
    }
}

public class UpdateGroupEndpoint : Endpoint<UpdateGroupRequest>
{
    private readonly IGroupService groupService;

    public UpdateGroupEndpoint(IGroupService groupService)
    {
        this.groupService = groupService;
    }

    public override void Configure()
    {
        Put(ApiRoutes.Groups.ById);
        Policies(ApiScopes.Read);
    }

    public override async Task HandleAsync(UpdateGroupRequest req, CancellationToken ct)
    {
        var groupId = Route<Guid>("groupId");
        var userId = User.GetSubject();

        if (!await groupService.IsGroupAdmin(groupId, userId, ct))
        {
            await Send.ForbiddenAsync(ct);
            return;
        }

        var updated = await groupService.UpdateGroupAsync(
            groupId,
            req.Name,
            DateOnly.FromDateTime(req.SeasonStart),
            DateOnly.FromDateTime(req.SeasonEnd),
            ct);
        if (!updated)
        {
            await Send.NotFoundAsync(ct);
            return;
        }

        await Send.NoContentAsync(ct);
    }
}
