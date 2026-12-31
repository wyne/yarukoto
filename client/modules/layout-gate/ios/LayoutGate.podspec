Pod::Spec.new do |s|
  s.name = 'LayoutGate'
  s.version = '1.0.0'
  s.summary = 'Hides the app while its layout changes shape'
  s.author = 'Yarukoto'
  s.homepage = 'https://github.com/wyne/yarukoto'
  s.platforms = { :ios => '16.4' }
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
