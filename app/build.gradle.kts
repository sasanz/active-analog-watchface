plugins {
    id("com.android.application") version "8.5.2"
}

android {
    namespace = "com.activeanalog.watchface"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.activeanalog.watchface"
        minSdk = 34
        targetSdk = 34
        versionCode = 2
        versionName = "1.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}