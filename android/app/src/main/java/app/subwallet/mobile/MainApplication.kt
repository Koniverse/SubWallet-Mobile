package app.subwallet.mobile

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import app.subwallet.mobile.nativeModules.RCTAppInstallerPackage
import app.subwallet.mobile.nativeModules.LegacySensitiveInfoMigrationPackage
import app.subwallet.mobile.nativeModules.RCTMinimizerPackage
import app.subwallet.mobile.nativeModules.RCTLocalWebServerPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
          add(RCTMinimizerPackage())
          add(RCTAppInstallerPackage())
          add(LegacySensitiveInfoMigrationPackage())
          add(RCTLocalWebServerPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
