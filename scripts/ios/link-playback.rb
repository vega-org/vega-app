# Run after pod install. The bridge belongs to the application target so it can
# import both React (CocoaPods) and AetherEngine (Swift Package Manager).
require 'xcodeproj'
require 'json'
root = File.expand_path('../..', __dir__)
path = Dir[File.join(root, 'ios/*.xcodeproj')].first or abort 'Missing iOS project'
project = Xcodeproj::Project.open(path)
target = project.targets.find { |t| t.product_type == 'com.apple.product-type.application' } or abort 'Missing app target'
url = 'https://github.com/superuser404notfound/AetherEngine'
ref = project.root_object.package_references.find { |p| p.repositoryURL == url }
ref ||= project.new(Xcodeproj::Project::Object::XCRemoteSwiftPackageReference)
ref.repositoryURL = url
ref.requirement = {'kind' => 'exactVersion', 'version' => '7.77.0'}
project.root_object.package_references << ref unless project.root_object.package_references.include?(ref)
product = target.package_product_dependencies.find { |p| p.product_name == 'AetherEngine' }
product ||= project.new(Xcodeproj::Project::Object::XCSwiftPackageProductDependency)
product.package = ref
product.product_name = 'AetherEngine'
target.package_product_dependencies << product unless target.package_product_dependencies.include?(product)
unless target.frameworks_build_phase.files.any? { |f| f.product_ref == product }
  build_file = project.new(Xcodeproj::Project::Object::PBXBuildFile)
  build_file.product_ref = product
  target.frameworks_build_phase.files << build_file
end
group = project.main_group.find_subpath('VegaPlayback', true)
group.set_source_tree('<group>')
Dir[File.join(root, 'native-src/playback-ios/*.{swift,m}')].sort.each do |file|
  relative = '../native-src/playback-ios/' + File.basename(file)
  file_ref = group.files.find { |f| f.path == relative } || group.new_file(relative)
  target.source_build_phase.add_file_reference(file_ref, true)
end
# The license folder is copied intact into the app and linked from About.
licenses = project.main_group.files.find { |f| f.path == '../licenses' } || project.main_group.new_file('../licenses')
licenses.last_known_file_type = 'folder'
target.resources_build_phase.add_file_reference(licenses, true)
target.build_configurations.each { |c| c.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '26.0' }
project.save
puts 'Linked AetherEngine 7.77.0 and Vega native playback bridge'
