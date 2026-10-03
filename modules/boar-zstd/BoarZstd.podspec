Pod::Spec.new do |s|
  s.name           = 'BoarZstd'
  s.version        = '0.1.0'
  s.summary        = 'Synchronous zstd decompression (vendored libzstd 1.5.7 decoder, BSD) for knowledge-pack blocks.'
  s.license        = 'MIT'
  s.authors        = 'BOAR'
  s.homepage       = 'https://github.com/rferrari/boar-app'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'GCC_OPTIMIZATION_LEVEL' => '3',
    'GCC_PREPROCESSOR_DEFINITIONS' => '$(inherited) NDEBUG=1'
  }

  # boar_zstd.c #includes cpp/vendor/zstddeclib.c (one translation unit), so the vendored file is preserved, not compiled.
  s.source_files = 'ios/**/*.swift', 'cpp/boar_zstd.{c,h}'
  s.public_header_files = 'cpp/boar_zstd.h'
  s.preserve_paths = 'cpp/vendor/**'
end
