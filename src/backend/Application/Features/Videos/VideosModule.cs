using Microsoft.Extensions.DependencyInjection;

namespace Application.Features.Videos;

public static class VideosModule
{
    extension(IServiceCollection services)
    {
        public IServiceCollection AddVideosFeature()
        {
            services.AddOptions<UploadOptions>().BindConfiguration(UploadOptions.Position);

            services.AddScoped<IVideoService, VideoService>();
            services.AddScoped<IVideoUploaderService, VideoUploaderService>();
            services.AddScoped<IThumbnailUrlService, ThumbnailUrlService>();
            return services;
        }
    }
}
