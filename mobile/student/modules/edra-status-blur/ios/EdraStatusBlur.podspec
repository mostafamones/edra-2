Pod::Spec.new do |s|
  s.name           = 'EdraStatusBlur'
  s.version        = '0.1.0'
  s.summary        = 'Status bar blur for Edra Student'
  s.description    = 'Blur scrolling content behind the iOS status bar.'
  s.author         = 'Edra'
  s.homepage       = 'https://github.com/mostafamones/edra'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '17.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.swift'
end
