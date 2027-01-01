Pod::Spec.new do |s|
  s.name = 'VegaIOS'
  s.version = '0.1.0'
  s.summary = 'iOS services for the Vega port'
  s.homepage = 'https://github.com/vega-org/vega-app'
  s.license = { :type => 'Vega Noncommercial Share-Alike 1.0', :file => '../../LICENSE' }
  s.author = 'Vega contributors'
  s.source = { :git => 'https://github.com/vega-org/vega-app.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.0'
  s.source_files = '*.{swift,h,m}'
  s.public_header_files = 'VegaOrientation.h'
  s.frameworks = 'UIKit', 'WebKit', 'AVKit', 'AVFoundation', 'MediaPlayer'
  s.weak_frameworks = 'CarPlay'
  s.dependency 'React-Core'
  s.dependency 'react-native-orientation-locker'
end
