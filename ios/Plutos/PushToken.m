// The bridge for PushToken.swift: exposes it to JS as NativeModules.PushToken.
#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(PushToken, NSObject)

RCT_EXTERN_METHOD(permission:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(request:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(token:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(remove:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(clearShown:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)

@end
