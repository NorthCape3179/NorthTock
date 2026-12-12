param(
    [string]$SdkPath = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME }
                        elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT }
                        else { Join-Path $env:LOCALAPPDATA 'Android/Sdk' })
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Invoke-Build {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed with exit code $LASTEXITCODE" }
}

$project = Split-Path -Parent $PSScriptRoot
$sdk = (Resolve-Path -LiteralPath $SdkPath).Path
$platform = @((Join-Path $sdk 'platforms/android-35/android.jar'), (Join-Path $sdk 'platform/android-35/android.jar')) |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
$tools = Get-ChildItem -LiteralPath (Join-Path $sdk 'build-tools') -Directory |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'aapt2.exe') } |
    Sort-Object Name -Descending | Select-Object -First 1 -ExpandProperty FullName
if (!$platform -or !$tools) { throw 'Android SDK 35 and Android Build Tools are required.' }

Push-Location -LiteralPath $project
try {
    $module = "android-app"
    $name = "NorthTock"
    $manifest = "$module/src/main/AndroidManifest.xml"
    $scratch = "target/$module"
    $build = "$scratch/work-$([Guid]::NewGuid().ToString('N'))"
    $androidJar = "$build/android.jar"
    $classes = "$build/classes"
    $dex = "$build/dex"
    $resources = "$build/resources.zip"
    $apk = "$build/unsigned.apk"
    $aligned = "$build/aligned.apk"
    $metadata = [xml](Get-Content -LiteralPath $manifest -Raw)
    $version = $metadata.DocumentElement.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
    $output = "$scratch/NorthTock-$version.apk"
    $signing = Join-Path $env:LOCALAPPDATA "NorthTock/LocalSigning"
    $store = Join-Path $signing "$name.p12"
    $passwordFile = Join-Path $signing 'key-password.txt'
    New-Item -ItemType Directory -Force -Path $classes, $dex, $signing | Out-Null
    Copy-Item -LiteralPath $platform -Destination $androidJar -Force
    if (!(Test-Path -LiteralPath $passwordFile)) {
        if (Test-Path -LiteralPath $store) { throw 'The APK signing password file is missing.' }
        New-Item -ItemType File -Path $passwordFile -Value ([Guid]::NewGuid().ToString('N')) | Out-Null
    }
    $env:NORTHTOCK_SIGNING_PASSWORD = (Get-Content -LiteralPath $passwordFile -Raw).Trim()
    if (!(Test-Path -LiteralPath $store)) {
        Invoke-Build 'keytool.exe' @('-genkeypair', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
            '-storetype', 'PKCS12', '-keystore', $store, '-alias', $name,
            '-storepass:env', 'NORTHTOCK_SIGNING_PASSWORD', '-dname', "CN=$name Local Build")
    }

    $assetArgs = @()
    $assets = "$build/assets"
    New-Item -ItemType Directory -Force -Path $assets | Out-Null
    Get-ChildItem -LiteralPath "$module/src/main/assets" -File | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $assets
    }
    Copy-Item -LiteralPath 'js/home-greeting.js' -Destination $assets
    $generated = "$build/generated"
    New-Item -ItemType Directory -Force -Path $generated | Out-Null
    $assetArgs += @('-A', $assets, '--java', $generated)

    $sources = @(Get-ChildItem -LiteralPath "$module/src/main/java", 'android-shared/src/main/java' -Recurse -File -Filter '*.java' |
        Select-Object -ExpandProperty FullName)
    Invoke-Build (Join-Path $tools 'aapt2.exe') @('compile', '--dir', "$module/src/main/res", '-o', $resources)
    Invoke-Build (Join-Path $tools 'aapt2.exe') (@('link', '--auto-add-overlay', '-I', $androidJar, '--manifest', $manifest,
        '-R', $resources, '-o', $apk) + $assetArgs)
    $sources += @(Get-ChildItem -LiteralPath $generated -Recurse -File -Filter 'R.java' | Select-Object -ExpandProperty FullName)
    $classPath = $androidJar
    Invoke-Build 'javac.exe' (@('--release', '11', '-encoding', 'UTF-8', '-classpath', $classPath, '-d', $classes) + $sources)
    Invoke-Build 'jar.exe' @('--create', '--file', "$build/classes.jar", '-C', $classes, '.')
    Invoke-Build (Join-Path $tools 'd8.bat') (@('--release', '--lib', $androidJar, '--min-api', '26', '--output', $dex,
        "$build/classes.jar"))
    Invoke-Build 'jar.exe' @('--update', '--file', $apk, '-C', $dex, 'classes.dex')
    Invoke-Build (Join-Path $tools 'zipalign.exe') @('-f', '-p', '4', $apk, $aligned)
    Invoke-Build (Join-Path $tools 'apksigner.bat') @('sign', '--ks', $store, '--ks-key-alias', $name,
        '--ks-pass', 'env:NORTHTOCK_SIGNING_PASSWORD', '--v4-signing-enabled', 'false', '--out', $output, $aligned)
    Invoke-Build (Join-Path $tools 'apksigner.bat') @('verify', '--verbose', $output)
    Get-Item -LiteralPath $output | Select-Object FullName, Length
} finally {
    Remove-Item Env:NORTHTOCK_SIGNING_PASSWORD -ErrorAction SilentlyContinue
    Pop-Location
}
