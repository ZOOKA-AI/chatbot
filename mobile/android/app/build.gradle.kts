plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing comes from the CI environment only. Without it the release build falls back to
// the debug key, which is fine for a sideloaded test build and never needs a secret in the repo.
val releaseStore = System.getenv("ZOOKA_SCREEN_KEYSTORE")
val versionCodeFromCi = System.getenv("ZOOKA_SCREEN_VERSION_CODE")?.toIntOrNull()

android {
    namespace = "ai.zooka.screen"
    compileSdk = 35

    defaultConfig {
        applicationId = "ai.zooka.screen"
        minSdk = 24
        targetSdk = 35
        versionCode = versionCodeFromCi ?: 1
        versionName = "1.0.${versionCodeFromCi ?: 0}"
        buildConfigField("String", "ZOOKA_ORIGIN", "\"https://zooka-ai.com\"")
    }

    signingConfigs {
        if (releaseStore != null) {
            create("release") {
                storeFile = file(releaseStore)
                storePassword = System.getenv("ZOOKA_SCREEN_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ZOOKA_SCREEN_KEY_ALIAS")
                keyPassword = System.getenv("ZOOKA_SCREEN_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
        viewBinding = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module", "META-INF/AL2.0", "META-INF/LGPL2.1")
    }
}

dependencies {
    implementation("io.livekit:livekit-android:2.30.0")
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("com.google.android.material:material:1.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")

    testImplementation("junit:junit:4.13.2")
}
