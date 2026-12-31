Pod::Spec.new do |s|
  s.name = 'TaskList'
  s.version = '1.0.0'
  s.summary = 'Native context menus and local drag and drop for task lists'
  s.author = 'Yarukoto'
  s.homepage = 'https://github.com/wyne/yarukoto'
  s.platforms = { :ios => '16.4' }
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
