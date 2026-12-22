# ONNX Runtime for iOS, taken from Microsoft's NuGet package. The usual CocoaPods source,
# download.onnxruntime.ai, has a broken certificate, so `pod install` fails with it:
# https://github.com/microsoft/onnxruntime/issues/34408
# Keep the version equal to onnxruntime-react-native's in package.json.
Pod::Spec.new do |spec|
  spec.name           = 'onnxruntime-c'
  spec.version        = '1.24.3'
  spec.summary        = 'ONNX Runtime C/C++ pod'
  spec.homepage       = 'https://github.com/microsoft/onnxruntime'
  spec.authors        = { 'ONNX Runtime' => 'onnxruntime@microsoft.com' }
  spec.license        = { :type => 'MIT', :file => 'LICENSE' }
  spec.source         = {
    :http => "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/#{spec.version}/microsoft.ml.onnxruntime.#{spec.version}.nupkg",
    :type => 'zip',
    :sha256 => 'e4ab3b236c1b803e1e7167fe9a75caa1b82a2fd4ae82abbd130937c07517bcdb',
  }
  spec.prepare_command = <<-CMD
    unzip -qo runtimes/ios/native/onnxruntime.xcframework.zip
    mkdir -p Headers
    cp onnxruntime.xcframework/ios-arm64/onnxruntime.framework/Headers/*.h Headers/
    rm -rf runtimes
  CMD
  spec.platform            = :ios, '15.1'
  spec.static_framework    = true
  spec.vendored_frameworks = 'onnxruntime.xcframework'
  spec.source_files        = 'Headers/*.h'
  spec.frameworks          = 'Foundation'
  spec.weak_framework      = 'CoreML'
  spec.library             = 'c++'
end
