using Microsoft.Extensions.DependencyInjection;

namespace Application.Features.AnonymousSharing;

public static class AnonymousSharingModule
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddAnonymousSharingFeature()
        {
            services.AddScoped<IAnonymousShareLinkService, AnonymousShareLinkService>();
            return services;
        }
    }
}
