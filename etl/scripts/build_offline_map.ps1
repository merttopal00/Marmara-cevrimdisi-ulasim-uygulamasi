<#
.SYNOPSIS
Extracts an offline PMTiles vector map covering Istanbul + Kocaeli (Marmara)
from a Protomaps basemap build using the `pmtiles` CLI.

.EXAMPLE
.\etl\scripts\build_offline_map.ps1 -SourceUrl "https://build.protomaps.com/20261128.pmtiles"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$SourceUrl,

    [string]$OutFile = "$PSScriptRoot\..\dist\marmara_map.pmtiles",

    # Istanbul + Kocaeli bounding box: minLon,minLat,maxLon,maxLat
    [string]$Bbox = "27.90,40.50,30.60,41.60",

    [int]$MaxZoom = 15
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command pmtiles -ErrorAction SilentlyContinue)) {
    Write-Error "pmtiles CLI not found. Install from https://github.com/protomaps/go-pmtiles/releases"
}

$outDir = Split-Path -Parent $OutFile
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Write-Host "[Map] Extracting Marmara offline PMTiles ($Bbox, z0..z$MaxZoom)..."
& pmtiles extract $SourceUrl $OutFile --bbox="$Bbox" --maxzoom=$MaxZoom

if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

$sizeMb = [math]::Round((Get-Item $OutFile).Length / 1MB, 2)
Write-Host "[Map] Created $OutFile ($sizeMb MB)"
