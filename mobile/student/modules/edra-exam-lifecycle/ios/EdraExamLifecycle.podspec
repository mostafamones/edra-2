Pod::Spec.new do |s|
  s.name           = 'EdraExamLifecycle'
  s.version        = '0.1.0'
  s.summary        = 'Exam lifecycle hints for Edra Student'
  s.description    = 'Screen lock and active call observations during an exam absence, and keep-awake while answering.'
  s.author         = 'Edra'
  s.homepage       = 'https://github.com/mostafamones/edra'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '17.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'CallKit', 'LocalAuthentication'
  s.source_files   = '**/*.swift'
end
