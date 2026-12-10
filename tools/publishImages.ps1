#Requires -Version 5.1
<#
.SYNOPSIS
  Build the TB.DanceDance images and push them to the homelab registry.

.DESCRIPTION
  GitHub Actions does not publish images. This script builds api, authserver, converter
  and web locally, tags them with the git short SHA and latest, then pushes them to the
  registry.

  Do not put registry passwords in this file. Log in once (docker login), or pass -Login
  with HOMELAB_REGISTRY_USER / HOMELAB_REGISTRY_PASSWORD in the environment.

.EXAMPLE
  .\tools\publishImages.ps1

.EXAMPLE
  .\tools\publishImages.ps1 -Services api,authserver -Tag 1.2.0

.EXAMPLE
  .\tools\publishImages.ps1 -SkipPush
#>
[CmdletBinding()]
param(
    [string] $Registry = 'registry.home.tomb.my.id',
    [string] $Namespace = 'tbdancedance',
    [string] $Tag = '',
    [string] $Platform = 'linux/amd64',
    [ValidateSet('api', 'authserver', 'converter', 'web')]
    [string[]] $Services = @('api', 'authserver', 'converter', 'web'),
    [switch] $Login,
    [switch] $SkipPush,
    [switch] $SkipLatest
)

$ErrorActionPreference = 'Stop'

function Invoke-Docker {
    param([Parameter(Mandatory)][string[]] $DockerArgs)
    & docker @DockerArgs
    if ($LASTEXITCODE -ne 0) {
        throw "docker $($DockerArgs -join ' ') failed with exit code $LASTEXITCODE"
    }
}

function Get-GitTag {
    $sha = (git rev-parse --short HEAD)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($sha)) {
        return (Get-Date -Format 'yyyyMMddHHmmss')
    }
    return $sha.Trim()
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

try {
    if ([string]::IsNullOrWhiteSpace($Tag)) {
        $Tag = Get-GitTag
    }

    # Same Dockerfiles and build contexts as the gated-docker-* jobs in .github/workflows/pr-gated.yaml
    $imageMap = @{
        api        = @{ Context = 'src';              Dockerfile = 'src/backend/TB.DanceDance.API/Dockerfile' }
        authserver = @{ Context = 'src';              Dockerfile = 'src/authserver/Dockerfile' }
        converter  = @{ Context = 'src/backend';      Dockerfile = 'src/backend/TB.DanceDance.Services.Converter.Deamon/Dockerfile' }
        web        = @{ Context = 'src/my-dance.web'; Dockerfile = 'src/my-dance.web/Dockerfile' }
    }

    Write-Host "Registry : $Registry"
    Write-Host "Namespace: $Namespace"
    Write-Host "Tag      : $Tag"
    Write-Host "Platform : $Platform"
    Write-Host "Services : $($Services -join ', ')"
    Write-Host ""

    if ($Login) {
        $user = $env:HOMELAB_REGISTRY_USER
        $pass = $env:HOMELAB_REGISTRY_PASSWORD
        if ([string]::IsNullOrWhiteSpace($user) -or [string]::IsNullOrWhiteSpace($pass)) {
            throw 'Set HOMELAB_REGISTRY_USER and HOMELAB_REGISTRY_PASSWORD before using -Login.'
        }
        $pass | docker login $Registry -u $user --password-stdin
        if ($LASTEXITCODE -ne 0) {
            throw "docker login $Registry failed."
        }
    }

    foreach ($service in $Services) {
        $spec = $imageMap[$service]
        $image = "$Registry/$Namespace/${service}"
        $tags = @("${image}:${Tag}")
        if (-not $SkipLatest) {
            $tags += "${image}:latest"
        }

        $buildArgs = @('build', '--platform', $Platform, '-f', $spec.Dockerfile)
        foreach ($tagged in $tags) {
            $buildArgs += @('-t', $tagged)
        }
        $buildArgs += $spec.Context

        Write-Host "==> Building $service -> $($tags -join ', ')"
        Invoke-Docker -DockerArgs $buildArgs

        if (-not $SkipPush) {
            foreach ($tagged in $tags) {
                Write-Host "==> Pushing $tagged"
                Invoke-Docker -DockerArgs @('push', $tagged)
            }
        }
    }

    Write-Host ""
    Write-Host "Done. Image tag: $Tag"
}
finally {
    Pop-Location
}
