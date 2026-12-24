"""Generate the native iPad app target from its Swift sources and resources."""
from pathlib import Path
import hashlib
import json
root=Path(__file__).resolve().parents[1]
src=root/'Shangan'
project=root/'Shangan.xcodeproj'
project.mkdir(exist_ok=True)
def uid(name): return hashlib.sha1(('shangan:'+name).encode()).hexdigest()[:24].upper()
def quote(value): return json.dumps(value,ensure_ascii=False)
obj={}
def add(name,kind,spec):
    obj[uid(name)]='{ isa = '+kind+'; '+spec+' };'
    return uid(name)
def items(x):return '('+''.join(k+',' for k in x)+')'
sources=[];resources=[];refs=[]
for path in sorted([p.name for p in src.glob('*.swift')]+['Assets.xcassets','Resources/chongqing.webp','Resources/Offline.txt','Resources/PrivacyInfo.xcprivacy']):
    swift=path.endswith('.swift')
    ext='sourcecode.swift' if swift else ('folder.assetcatalog' if path.endswith('xcassets') else 'file')
    ref=add(path,'PBXFileReference',f'lastKnownFileType = {ext}; path = {quote(path)}; sourceTree = "<group>";')
    refs.append(ref)
    b=add(path+'-build','PBXBuildFile',f'fileRef = {ref};')
    (sources if swift else resources).append(b)
app=add('product','PBXFileReference','explicitFileType = wrapper.application; includeInIndex = 0; path = Shangan.app; sourceTree = BUILT_PRODUCTS_DIR;')
srcgrp=add('src','PBXGroup',f'children = {items(refs)}; path = Shangan; sourceTree = "<group>";')
prodgrp=add('products','PBXGroup',f'children = ({app},); name = Products; sourceTree = "<group>";')
main=add('main','PBXGroup',f'children = ({srcgrp},{prodgrp},); sourceTree = "<group>";')
phases=[]
for key,files in [('Sources',sources),('Frameworks',[]),('Resources',resources)]:
    phases.append(add(key,'PBX'+key+'BuildPhase','buildActionMask = 2147483647; files = '+items(files)+'; runOnlyForDeploymentPostprocessing = 0;'))
lists=[]
for kind in ('project','target'):
    configs=[]
    for name in ('Debug','Release'):
        if kind=='project':
            settings={'SDKROOT':'iphoneos','SWIFT_VERSION':'5.0','IPHONEOS_DEPLOYMENT_TARGET':'16.0','CLANG_ENABLE_MODULES':'YES','SWIFT_OPTIMIZATION_LEVEL':'-Onone' if name=='Debug' else '-O','ENABLE_USER_SCRIPT_SANDBOXING':'YES'}
            if name=='Debug':settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS']='DEBUG $(inherited)'
        else:
            settings={
                'ASSETCATALOG_COMPILER_APPICON_NAME':'AppIcon','PRODUCT_BUNDLE_IDENTIFIER':'com.qinleilxl.shangan.study',
                'GENERATE_INFOPLIST_FILE':'YES','INFOPLIST_KEY_CFBundleDisplayName':'上岸手记',
                'INFOPLIST_KEY_UIApplicationSceneManifest_Generation':'YES','INFOPLIST_FILE':'Shangan/Resources/Launch.plist',
                'INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad':'UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown',
                'PRODUCT_NAME':'Shangan','CODE_SIGN_STYLE':'Automatic','CURRENT_PROJECT_VERSION':'42','MARKETING_VERSION':'2.4.6',
                'SUPPORTED_PLATFORMS':'iphoneos iphonesimulator','TARGETED_DEVICE_FAMILY':'2','SUPPORTS_MACCATALYST':'NO',
                'LD_RUNPATH_SEARCH_PATHS':'$(inherited) @executable_path/Frameworks'}
        raw=' '.join(k+' = '+quote(v)+';' for k,v in settings.items())
        configs.append(add(kind+name,'XCBuildConfiguration','buildSettings = { '+raw+' }; name = '+name+';'))
    lists.append(add(kind+'-config','XCConfigurationList','buildConfigurations = '+items(configs)+'; defaultConfigurationIsVisible = 0; defaultConfigurationName = Release;'))
target=add('target','PBXNativeTarget',f'buildConfigurationList = {lists[1]}; buildPhases = {items(phases)}; buildRules = (); dependencies = (); name = Shangan; productName = Shangan; productReference = {app}; productType = "com.apple.product-type.application";')
pbx=add('project','PBXProject',f'attributes = {{ BuildIndependentTargetsInParallel = YES; }}; buildConfigurationList = {lists[0]}; compatibilityVersion = "Xcode 14.0"; developmentRegion = "zh-Hans"; knownRegions = ("zh-Hans",en,Base); mainGroup = {main}; productRefGroup = {prodgrp}; projectDirPath = ""; projectRoot = ""; targets = ({target},);')
(project/'project.pbxproj').write_text('// !$*UTF8*$!\n{\n archiveVersion = 1; classes = {}; objectVersion = 56;\n objects = {\n'+'\n'.join('   '+k+' = '+v for k,v in obj.items())+'\n };\n rootObject = '+pbx+';\n}\n')
