#Requires -Version 5.1
<#
.SYNOPSIS
  Build the TB.DanceDance images and push them to the homelab registry.

.DESCRIPTION
  GitHub Actions does not publish images. This script builds api, authserver, converter
  and web locally, tags them and pushes them to the registry.

  Tags follow the rules the former GitHub workflow used:
    release tag on HEAD, e.g. v1.2.0      -> 1.2.0, 1.2, latest
    pre-release tag, e.g. v1.2.0-beta     -> 1.2.0-beta
    open pull request for the branch      -> alpha-pr-<number>-<sha>
    none of the above                     -> alpha-<sha>
  -Tag overrides the detection: a version (1.2.0 or v1.2.0) expands as above, any other
  value is used as it is.

  Do not put registry passwords in this file. Log in once (docker login), or pass -Login
  with HOMELAB_REGISTRY_USER / HOMELAB_REGISTRY_PASSWORD in the environment.

.EXAMPLE
  .\tools\publishImages.ps1

.EXAMPLE
  .\tools\publishImages.ps1 -Services api,authserver -Tag 1.2.0

.EXAMPLE
  .\tools\publishImages.ps1 -PullRequest 128

.EXAMPLE
  .\tools\publishImages.ps1 -SkipPush
#>
[CmdletBinding()]
param(
    [string] $Registry = 'registry.home.tomb.my.id',
    [string] $Namespace = 'tbdancedance',
    [string] $Tag = '',
    [int] $PullRequest = 0,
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

$semverPattern = '^v?(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)(?<pre>-[0-9A-Za-z.-]+)?$'

# 1.2.0 -> 1.2.0, 1.2, latest; a pre-release keeps only its full version.
function Get-VersionTags {
    param([Parameter(Mandatory)][string] $Version)
    $match = [regex]::Match($Version, $semverPattern)
    $full = $Version -replace '^v', ''
    if ($match.Groups['pre'].Success) {
        return @($full)
    }
    $tags = @($full, "$($match.Groups['major'].Value).$($match.Groups['minor'].Value)")
    if (-not $SkipLatest) {
        $tags += 'latest'
    }
    return $tags
}

function Get-OpenPullRequestNumber {
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
        return 0
    }
    # gh writes to stderr when the branch has no pull request; that is not an error here.
    $ErrorActionPreference = 'Continue'
    $json = gh pr view --json number,state 2>$null
    if ($LASTEXITCODE -ne 0) {
        return 0
    }
    $pr = $json | ConvertFrom-Json
    if ($pr.state -ne 'OPEN') {
        return 0
    }
    return $pr.number
}

function Get-ImageTags {
    if (-not [string]::IsNullOrWhiteSpace($Tag)) {
        if ($Tag -match $semverPattern) {
            return Get-VersionTags $Tag
        }
        return @($Tag)
    }

    $sha = (git rev-parse --short=7 HEAD)
    if ($LASTEXITCODE -ne 0) {
        throw 'Cannot read the git commit. Pass -Tag.'
    }

    if ($PullRequest -eq 0) {
        $releaseTag = @(git tag --points-at HEAD --sort=-v:refname) |
            Where-Object { $_ -match "^v" -and $_ -match $semverPattern } |
            Select-Object -First 1
        if ($releaseTag) {
            return Get-VersionTags $releaseTag
        }
    }

    $number = $PullRequest
    if ($number -eq 0) {
        $number = Get-OpenPullRequestNumber
    }
    if ($number -gt 0) {
        return @("alpha-pr-$number-$sha")
    }
    return @("alpha-$sha")
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot

try {
    $imageTags = @(Get-ImageTags)

    # Same Dockerfiles and build contexts as the gated-docker-* jobs in .github/workflows/pr-gated.yaml
    $imageMap = @{
        api        = @{ Context = 'src';              Dockerfile = 'src/backend/TB.DanceDance.API/Dockerfile' }
        authserver = @{ Context = 'src';              Dockerfile = 'src/authserver/Dockerfile' }
        converter  = @{ Context = 'src/backend';      Dockerfile = 'src/backend/TB.DanceDance.Services.Converter.Deamon/Dockerfile' }
        web        = @{ Context = 'src/my-dance.web'; Dockerfile = 'src/my-dance.web/Dockerfile' }
    }

    Write-Host "Registry : $Registry"
    Write-Host "Namespace: $Namespace"
    Write-Host "Tags     : $($imageTags -join ', ')"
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
        $tags = @($imageTags | ForEach-Object { "${image}:$_" })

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
    Write-Host "Done. Image tags: $($imageTags -join ', ')"
}
finally {
    Pop-Location
}
