Pod::Spec.new do |s|
  s.name             = 'EdraNotificationPermission'
  s.version          = '0.1.0'
  s.summary          = 'iOS notification authorization for Edra Student'
  s.description      = 'Reads and requests UNUserNotificationCenter authorization status without registering for remote push tokens.'
  s.author           = 'Edra'
  s.homepage         = 'https://github.com/mostafamones/edra'
  s.license          = { :type => 'UNLICENSED' }
  s.platforms        = { :ios => '17.0' }
  s.source           = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks       = 'UserNotifications'
  s.source_files     = '**/*.swift'
end
