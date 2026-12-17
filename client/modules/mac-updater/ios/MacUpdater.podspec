Pod::Spec.new do |s|
  s.name           = 'MacUpdater'
  s.version        = '1.0.0'
  s.summary        = 'In-place updates for the Mac app'
  s.description    = 'Starts the Sparkle updater that release builds of the Mac app carry, and lets JS ask it to check for updates.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
  s.public_header_files = "YKSparkle.h"
end
