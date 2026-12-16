using Application.Features.Videos.UploadProxy;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.DependencyInjection;

namespace Application.Features.Videos;

public static class VideosModule
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddVideosFeature()
        {
            services.AddOptions<UploadOptions>().BindConfiguration(UploadOptions.Position);
            // Signs the tokens in proxy upload URLs. Instances that serve the same clients must share
            // the key ring (the API container persists it in /home/app/.aspnet/DataProtection-Keys).
            services.AddDataProtection();
            services.AddSingleton<IUploadProxyTokenService, UploadProxyTokenService>();
            services.AddSingleton<IUploadUrlProvider, UploadUrlProvider>();

            services.AddScoped<IVideoService, VideoService>();
            services.AddScoped<IVideoUploaderService, VideoUploaderService>();
            services.AddScoped<IThumbnailUrlService, ThumbnailUrlService>();
            return services;
        }
    }
}
