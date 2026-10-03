cmake_minimum_required(VERSION 3.13)
project(boarzstd C)
# One translation unit: boar_zstd.c #includes the vendored zstd decoder (cpp/vendor/zstddeclib.c).
add_library(boarzstd SHARED
  src/main/cpp/boar_zstd_jni.c
  ../cpp/boar_zstd.c)
target_compile_options(boarzstd PRIVATE -O3 -DNDEBUG -fvisibility=hidden)
target_link_options(boarzstd PRIVATE "-Wl,-z,max-page-size=16384")
