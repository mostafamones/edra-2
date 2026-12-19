Pod::Spec.new do |s|
  s.name           = 'EdraSheet'
  s.version        = '0.1.0'
  s.summary        = 'Native sheets for Edra Student'
  s.description    = 'Content-sized iOS sheets with a native close button.'
  s.author         = 'Edra'
  s.homepage       = 'https://github.com/mostafamones/edra'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '17.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files   = '**/*.swift'
end
